"""Sensor platform for Wanas integration."""

from __future__ import annotations

from datetime import datetime
from math import isfinite

from homeassistant.components.sensor import (
    RestoreSensor,
    SensorDeviceClass,
    SensorEntity,
    SensorStateClass,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import PERCENTAGE, EntityCategory, UnitOfEnergy, UnitOfPower
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity
from homeassistant.util import dt as dt_util

from .accounting import PERIODS, ZONE, Ledger
from .clock import decode_clock
from .const import (
    BINARY_SENSOR_DESCRIPTIONS,
    CLOCK_DATE_ADDRESS,
    CLOCK_TIME_ADDRESS,
    SCHEDULE_DAY_ADDRESS,
    SCHEDULE_DAYS,
    SCHEDULE_FIRST_ADDRESS,
    SCHEDULE_REGISTER_COUNT,
    SENSOR_DESCRIPTIONS,
    WanasSensorDescription,
)
from .coordinator import WanasCoordinator
from .entity import device_info, device_key, schedule_entity_available
from .evaporation import STATES as MAT_STATES
from .evaporation import UNITS as EVAP_UNITS
from .evaporation import Evaporation
from .recovery import Recovery, compute, valid_temperature
from .schedule import DAY_MINUTES, day_periods, summary

# Read-only, values come from the coordinator.
PARALLEL_UPDATES = 0


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up Wanas sensor entities."""
    coordinator: WanasCoordinator = entry.runtime_data
    entities: list[SensorEntity] = [
        WanasSensor(coordinator, entry, desc)
        for desc in SENSOR_DESCRIPTIONS
        if coordinator.has_feature(desc.feature)
    ]
    entities.append(WanasClockSensor(coordinator, entry))
    entities.append(WanasScheduleSensor(coordinator, entry))
    entities.append(WanasCurrentPeriodSensor(coordinator, entry))
    entities.append(WanasRecoveryPowerSensor(coordinator, entry))
    entities.append(WanasRecoveryEfficiencySensor(coordinator, entry))
    entities.append(WanasRecoveredEnergySensor(coordinator, entry))
    monitor = Monitor(coordinator)
    monitor.update()
    entry.async_on_unload(coordinator.async_add_listener(monitor.update))
    entities.extend(Metric(monitor, entry, key, unit) for key, unit in UNITS.items()
                    if coordinator.monitor_options.get("combo_supply")
                    or not key.startswith(("extra_", "factory_", "power_gap", "evap_")))
    async_add_entities(entities)


class WanasSensor(CoordinatorEntity[WanasCoordinator], SensorEntity):
    """Representation of a Wanas sensor."""

    _attr_has_entity_name = True

    def __init__(
        self,
        coordinator: WanasCoordinator,
        entry: ConfigEntry,
        description: WanasSensorDescription,
    ) -> None:
        """Initialize the sensor."""
        super().__init__(coordinator)
        self._description = description
        self._attr_unique_id = f"{device_key(entry)}_{description.key}"
        self._attr_translation_key = description.key
        # Setting _attr_name at all wins over translation_key in Entity._name_internal,
        # so only set it when the advanced register options carry a name the user
        # actually changed. Otherwise the translated name is used.
        name = coordinator.registers.get(f"{description.key}_name", description.name)
        if name != description.name:
            self._attr_name = name
        self._attr_native_unit_of_measurement = description.unit
        self._attr_device_class = description.device_class
        self._attr_state_class = description.state_class
        self._attr_entity_category = description.entity_category
        self._attr_device_info = device_info(entry)

    @property
    def extra_state_attributes(self):
        d = self._description
        if d.key not in ("supply_temperature", "current_temperature"):
            return None
        c = self.coordinator
        address = c.registers.get(f"{d.key}_address", d.address)
        return {"register": address, "raw": (c.data or {}).get(address), "scale": d.scale,
                "combo_supply": c.monitor_options.get("combo_supply", False),
                "recovery_source": c.monitor_options.get("supply_source", "factory")}

    @property
    def native_value(self) -> float | int | None:
        """Return the sensor value."""
        if self.coordinator.data is None:
            return None
        address = self.coordinator.registers.get(
            f"{self._description.key}_address", self._description.address
        )
        if self.coordinator.data.get(address) in self._description.missing_raw_values:
            return None
        return WanasCoordinator.get_sensor_value(
            self.coordinator.data,
            address,
            self._description.data_type,
            self._description.scale,
        )


class WanasClockSensor(CoordinatorEntity[WanasCoordinator], SensorEntity):
    """The controller's own clock (registers 50 and 51), which the weekly program runs on.

    It drifts - minutes per week on the unit this was written against - and nothing
    sets it except the panel or the sync button, so it is worth being able to see.
    """

    _attr_has_entity_name = True
    _attr_translation_key = "controller_clock"
    _attr_device_class = SensorDeviceClass.TIMESTAMP
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, coordinator: WanasCoordinator, entry: ConfigEntry) -> None:
        """Initialize the clock sensor."""
        super().__init__(coordinator)
        self._attr_unique_id = f"{device_key(entry)}_controller_clock"
        self._attr_device_info = device_info(entry)

    @property
    def native_value(self) -> datetime | None:
        """Return the controller time as an aware datetime."""
        data = self.coordinator.data
        if not data or CLOCK_DATE_ADDRESS not in data or CLOCK_TIME_ADDRESS not in data:
            return None
        return decode_clock(
            data[CLOCK_DATE_ADDRESS],
            data[CLOCK_TIME_ADDRESS],
            dt_util.get_default_time_zone(),
        )


class WanasScheduleSensor(CoordinatorEntity[WanasCoordinator], SensorEntity):
    """The selected schedule day in one line, the way the panel's table reads.

    State: '00:00-06:00 I 18° | 06:00-07:00 II 20° | ...'. Attributes carry the day and
    the five periods with from, until, speed and temperature.
    """

    _attr_has_entity_name = True
    _attr_translation_key = "schedule_summary"
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, coordinator: WanasCoordinator, entry: ConfigEntry) -> None:
        """Initialize the schedule sensor."""
        super().__init__(coordinator)
        self._attr_unique_id = f"{device_key(entry)}_schedule_summary"
        self._attr_device_info = device_info(entry)

    @property
    def available(self) -> bool:
        """Schedule summary needs registers 8 / 10-23."""
        return schedule_entity_available(self.coordinator, super().available)

    def _periods(self) -> list[dict] | None:
        data = self.coordinator.data
        addresses = range(SCHEDULE_FIRST_ADDRESS, SCHEDULE_FIRST_ADDRESS + SCHEDULE_REGISTER_COUNT)
        if not data or any(address not in data for address in addresses):
            return None
        return day_periods([data[address] for address in addresses])

    @property
    def native_value(self) -> str | None:
        """Return the summary line."""
        periods = self._periods()
        return summary(periods) if periods else None

    @property
    def extra_state_attributes(self) -> dict | None:
        """Return the selected day and its periods."""
        periods = self._periods()
        if not periods:
            return None
        day = (self.coordinator.data or {}).get(SCHEDULE_DAY_ADDRESS)
        return {
            "day": SCHEDULE_DAYS[day] if day is not None and 0 <= day < 7 else None,
            "periods": periods,
        }


class WanasCurrentPeriodSensor(CoordinatorEntity[WanasCoordinator], SensorEntity):
    """Which schedule period the unit runs now, from today's program in the week cache.

    State: the period number, 1-5. Attributes: from, until, speed, temperature and the
    day. Unknown until the first week read has finished.
    """

    _attr_has_entity_name = True
    _attr_translation_key = "current_period"

    def __init__(self, coordinator: WanasCoordinator, entry: ConfigEntry) -> None:
        """Initialize the current period sensor."""
        super().__init__(coordinator)
        self._attr_unique_id = f"{device_key(entry)}_current_period"
        self._attr_device_info = device_info(entry)

    @property
    def available(self) -> bool:
        """Current period comes from the week cache."""
        return schedule_entity_available(self.coordinator, super().available)

    def _now(self) -> tuple[str, dict] | None:
        week = self.coordinator.week
        if not week:
            return None
        now = dt_util.now()
        day = (now.weekday() + 1) % 7  # 0 = Sunday, as register 8 counts
        program = week.get(day)
        if not program:
            return None
        periods = day_periods(program)
        minutes = now.hour * 60 + now.minute
        for number, period in enumerate(periods, start=1):
            start = _minutes(period["from"])
            end = DAY_MINUTES if number == len(periods) else _minutes(period["until"])
            if start <= minutes < end:
                return SCHEDULE_DAYS[day], {"number": number, **period}
        return None

    @property
    def native_value(self) -> int | None:
        """Return the period number."""
        now = self._now()
        return now[1]["number"] if now else None

    @property
    def extra_state_attributes(self) -> dict | None:
        """Return the period's from, until, speed, temperature and the day."""
        now = self._now()
        if not now:
            return None
        day, period = now
        return {
            "day": day,
            "from": period["from"],
            "until": period["until"],
            "speed": period["speed"],
            "temperature": period["temperature"],
        }


# With any of these running, the supply temperature is no longer the exchanger's doing.
RECOVERY_BLOCKERS = ("bypass_state", "heater_state", "cooler_state", "gwc_state")

_SENSORS = {desc.key: desc for desc in SENSOR_DESCRIPTIONS}
_BINARY_SENSORS = {desc.key: desc for desc in BINARY_SENSOR_DESCRIPTIONS}


def reading(c, key):
    desc = _SENSORS[key]
    address = c.registers.get(f"{key}_address", desc.address)
    return WanasCoordinator.get_sensor_value(c.data or {}, address, desc.data_type, desc.scale)


def external(c, key, units):
    entity = c.monitor_options.get(key)
    state = c.hass.states.get(entity) if entity else None
    if not state or state.attributes.get("unit_of_measurement") not in units:
        return None
    try:
        value = float(state.state) * units[state.attributes["unit_of_measurement"]]
    except (ValueError, TypeError):
        return None
    return value if isfinite(value) else None


def supply(c):
    source = c.monitor_options.get("supply_source", "factory")
    if source == "external":
        return external(c, "external_temp", {"°C": 1})
    return reading(c, "current_temperature" if source == "extra" else "supply_temperature")


def current_recovery(coordinator: WanasCoordinator, probe=None) -> Recovery | None:
    """Recovery from the last poll, or None when it is unknown or not happening."""
    data = coordinator.data
    if not data:
        return None
    for key in RECOVERY_BLOCKERS:
        desc = _BINARY_SENSORS[key]
        if not coordinator.has_feature(desc.feature):
            continue
        address = coordinator.registers.get(f"{key}_address", desc.address)
        state = data.get(address)
        if state is None or state != 0:
            return None

    pump = coordinator.monitor_options.get("pump_entity")
    if pump and not coordinator.hass.states.is_state(pump, "off"):
        return None

    return compute(
        outdoor=reading(coordinator, "outdoor_temperature"),
        supply=supply(coordinator) if probe is None else reading(coordinator, probe),
        indoor=reading(coordinator, "indoor_temperature"),
        supply_airflow=reading(coordinator, "supply_airflow"),
        exhaust=reading(coordinator, "exhaust_temperature"),
        exhaust_airflow=reading(coordinator, "exhaust_airflow"),
    )


class _WanasRecoveryEntity(CoordinatorEntity[WanasCoordinator], SensorEntity):
    """Shared identity for the three heat recovery sensors."""

    _attr_has_entity_name = True
    _key: str

    def __init__(self, coordinator: WanasCoordinator, entry: ConfigEntry) -> None:
        """Initialize the recovery sensor."""
        super().__init__(coordinator)
        self._attr_translation_key = self._key
        self._attr_unique_id = f"{device_key(entry)}_{self._key}"
        self._attr_device_info = device_info(entry)


class WanasRecoveryPowerSensor(_WanasRecoveryEntity):
    """Heat (or, in summer, cooling) the exchanger hands to the supply air, in W.

    Unknown with the bypass open or a heater, cooler or ground loop running.
    """

    _key = "heat_recovery_power"
    _attr_device_class = SensorDeviceClass.POWER
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_native_unit_of_measurement = UnitOfPower.WATT

    @property
    def native_value(self) -> float | None:
        """Return the recovered power."""
        recovery = current_recovery(self.coordinator)
        return recovery.power if recovery else None

    @property
    def extra_state_attributes(self) -> dict | None:
        """Return the mode, the supply air temperature gain and the extract-side power."""
        recovery = current_recovery(self.coordinator)
        if not recovery:
            return None
        return {
            "mode": recovery.mode,
            "temperature_gain": recovery.delta,
            "extract_side_power": recovery.extract_power,
        }


class WanasRecoveryEfficiencySensor(_WanasRecoveryEntity):
    """Supply-side temperature ratio, (supply - outdoor) / (indoor - outdoor), in %."""

    _key = "heat_recovery_efficiency"
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_native_unit_of_measurement = PERCENTAGE

    @property
    def native_value(self) -> float | None:
        """Return the efficiency."""
        recovery = current_recovery(self.coordinator)
        return recovery.efficiency if recovery else None


class WanasRecoveredEnergySensor(_WanasRecoveryEntity, RestoreSensor):
    """Recovered power integrated over time, in kWh, for statistics and the Energy dashboard.

    Integrated on every poll with the trapezoid rule. A gap longer than MAX_GAP (Home
    Assistant stopped, the unit unreachable) is skipped rather than bridged, and while
    recovery is not happening nothing is added.
    """

    _key = "heat_recovery_energy"
    _attr_device_class = SensorDeviceClass.ENERGY
    _attr_state_class = SensorStateClass.TOTAL_INCREASING
    _attr_native_unit_of_measurement = UnitOfEnergy.KILO_WATT_HOUR
    _attr_suggested_display_precision = 2

    MAX_GAP = 600  # s

    def __init__(self, coordinator: WanasCoordinator, entry: ConfigEntry) -> None:
        """Initialize the energy sensor."""
        super().__init__(coordinator, entry)
        self._total = 0.0
        self._last: tuple[datetime, float] | None = None

    async def async_added_to_hass(self) -> None:
        """Restore the running total."""
        await super().async_added_to_hass()
        restored = await self.async_get_last_sensor_data()
        if restored is not None and isinstance(restored.native_value, (int, float)):
            self._total = float(restored.native_value)

    @callback
    def _handle_coordinator_update(self) -> None:
        recovery = current_recovery(self.coordinator) if self.coordinator.last_update_success else None
        now = dt_util.utcnow()
        if recovery is None:
            self._last = None
        else:
            if self._last is not None:
                since, power = self._last
                seconds = (now - since).total_seconds()
                if 0 < seconds <= self.MAX_GAP:
                    self._total += (power + recovery.power) / 2 * seconds / 3_600_000
            self._last = (now, recovery.power)
        super()._handle_coordinator_update()

    @property
    def native_value(self) -> float:
        """Return the recovered energy."""
        return round(self._total, 3)


def _minutes(text: str) -> int:
    hours, _, minutes = text.partition(":")
    return int(hours) * 60 + int(minutes)


UNITS = {
    **EVAP_UNITS,
    "factory_ratio": "%", "extra_ratio": "%", "factory_w": "W", "extra_w": "W",
    "factory_balance": "W", "extra_balance": "W", "power_gap": "W",
    "supply_ratio": "%", "extract_ratio": "%", "temperature_gap": "K",
    "supply_w": "W", "extract_w": "W", "balance": "W", "reliability": None,
    "electric_w": "W", "meter": "kWh",
    "quality": "%", "errors": None, "latency": "ms", "retries": None, "recovered": None,
    **{f"{kind}_{period}": unit for period in PERIODS
       for kind, unit in (("heat", "kWh"), ("electric", "kWh"), ("cost", "PLN"), ("ratio", None))},
}


class Monitor:
    """One sampler per entry, independent of dashboard visibility."""

    def __init__(self, coordinator):
        self.coordinator = coordinator
        self.ledger = Ledger()
        self.evap = Evaporation(coordinator.saved)
        self.ledger.db = coordinator.saved.setdefault("periods", {})
        self.values = {}
        self.last_save = None
        self.details = {}

    @callback
    def update(self):
        c = self.coordinator
        now = dt_util.utcnow().timestamp()
        values = c.stats.summary(now)
        self.values = values
        options = c.monitor_options
        electric = external(c, "power_entity", {"W": 1, "kW": 1000})
        if electric is not None and electric < 0:
            electric = None
        entity = options.get("power_entity")
        state = c.hass.states.get(entity) if entity else None
        reason = "ok"
        if not entity:
            reason = "not_configured"
        elif not state:
            reason = "not_found"
        elif state.state in ("unknown", "unavailable"):
            reason = state.state
        elif state.attributes.get("unit_of_measurement") not in ("W", "kW"):
            reason = "unsupported_unit"
        elif electric is None:
            reason = "invalid_power"
        report = state.last_reported if state else None
        self.power_details = {"entity": entity, "status": reason,
                              "last_report": report.isoformat() if report else None,
                              "age_seconds": max(0, int(now - report.timestamp())) if report else None}
        values["electric_w"] = electric
        values["meter"] = external(c, "energy_entity", {"Wh": .001, "kWh": 1, "MWh": 1000})
        r = current_recovery(c) if c.last_update_success else None
        if options.get("combo_supply") and c.last_update_success:
            for prefix, probe in (("factory", "supply_temperature"), ("extra", "current_temperature")):
                estimate = current_recovery(c, probe)
                if estimate:
                    values[prefix + "_ratio"] = estimate.supply_ratio
                    values[prefix + "_w"] = estimate.power
                    if estimate.extract_power is not None:
                        values[prefix + "_balance"] = estimate.power - estimate.extract_power
            if "factory_w" in values and "extra_w" in values:
                values["power_gap"] = values["factory_w"] - values["extra_w"]
        base = reading(c, "supply_temperature")
        extra = reading(c, "current_temperature")
        if c.last_update_success and valid_temperature(base) and valid_temperature(extra):
            values["temperature_gap"] = round(base - extra, 2)
        desc = _BINARY_SENSORS["humidifier_state"]
        humid = (c.data or {}).get(c.registers.get("humidifier_state_address", desc.address))
        if not c.has_feature(desc.feature):
            humid = 0
        if options.get("combo_supply"):
            active = (bool(humid) if c.last_update_success and c.has_feature(desc.feature)
                      and humid in (0, 1) else None)
            gap = values.get("temperature_gap") if "power_gap" in values else None
            values.update(self.evap.add(now, active, gap,
                                        reading(c, "supply_airflow") if gap is not None else None,
                                        options.get("pad"),
                                        tuple(reading(c, key) if c.last_update_success else None for key in
                                              ("room_humidity", "bathroom_1_humidity", "bathroom_2_humidity")),
                                        base if valid_temperature(base) else None))
        self.details = {"source": options.get("supply_source", "factory"),
                        "humidifier": humid, "pump_monitored": bool(options.get("pump_entity"))}
        status = "blocked"
        if r:
            values.update(supply_w=r.power, extract_w=r.extract_power, supply_ratio=r.supply_ratio,
                          extract_ratio=r.extract_ratio)
            if r.extract_power is not None:
                values["balance"] = r.power - r.extract_power
            status = "estimate"
            if r.supply_ratio is None or r.extract_ratio is None:
                status = "insufficient"
            elif not (0 <= r.supply_ratio <= 100 and 0 <= r.extract_ratio <= 100):
                status = "outside"
            elif humid == 1 and (not options.get("combo_supply") or self.evap.details.get("mode", "demand") == "demand"):
                status = "humidifying"
            elif abs(r.supply_ratio - r.extract_ratio) > 15:
                status = "divergent"
        values["reliability"] = status
        prices = options.get("peak_price", 1.299), options.get("low_price", .649)
        rows = self.ledger.add(now, r.power if r else None, electric, prices)
        for period, row in zip(PERIODS, rows):
            for kind in ("heat", "electric", "cost"):
                coverage = "heat_s" if kind == "heat" else "electric_s"
                if row[coverage]:
                    values[f"{kind}_{period}"] = round(row[kind], 5)
            if row["matched_electric"] > 0:
                values[f"ratio_{period}"] = round(row["matched_heat"] / row["matched_electric"], 2)
        if self.last_save != int(now // 60):
            self.last_save = int(now // 60)
            c.metrics_store.async_delay_save(lambda: c.saved, 5)


class Metric(CoordinatorEntity, SensorEntity):
    _attr_has_entity_name = True

    def __init__(self, monitor, entry, key, unit):
        super().__init__(monitor.coordinator)
        self.monitor = monitor
        self.key = key
        self.entity_id = f"sensor.wanas_{key}"
        self._attr_translation_key = f"monitor_{key}"
        self._attr_unique_id = f"{device_key(entry)}_monitor_{key}"
        self._attr_device_info = device_info(entry)
        self._attr_native_unit_of_measurement = unit
        if key == "evap_mat":
            self._attr_device_class = SensorDeviceClass.ENUM
            self._attr_options = MAT_STATES
        elif key == "reliability":
            self._attr_device_class = SensorDeviceClass.ENUM
            self._attr_options = ["estimate", "blocked", "outside", "insufficient", "humidifying", "divergent"]
        elif unit == "W":
            self._attr_device_class = SensorDeviceClass.POWER
        elif unit == "kWh":
            self._attr_device_class = SensorDeviceClass.ENERGY
        elif unit == "PLN":
            self._attr_device_class = SensorDeviceClass.MONETARY
        if key in ("evap_runtime_day", "evap_off_minutes", "evap_demand_day", "evap_valve_day", "evap_dry_minutes"):
            self._attr_device_class = SensorDeviceClass.DURATION
        if key in ("evap_day", "evap_month", "evap_year", "evap_runtime_day", "evap_energy_day", "evap_demand_day", "evap_valve_day"):
            self._attr_state_class = SensorStateClass.TOTAL_INCREASING
        elif key.startswith("cost_"):
            self._attr_state_class = SensorStateClass.TOTAL
        elif key.startswith(("heat_", "electric_")) and unit != "W":
            self._attr_state_class = SensorStateClass.TOTAL_INCREASING
        elif key not in ("meter", "reliability", "evap_mat"):
            self._attr_state_class = SensorStateClass.MEASUREMENT

    @property
    def last_reset(self):
        if not self.key.startswith("cost_"):
            return None
        period = self.key.split("_")[-1]
        stamp = self.monitor.ledger.db[period]["key"]
        fmt = {"day": "%Y-%m-%d", "month": "%Y-%m", "year": "%Y"}[period]
        return datetime.strptime(stamp, fmt).replace(tzinfo=ZONE)

    @property
    def available(self):
        return self.key in ("quality", "errors", "latency", "retries", "recovered") or super().available

    @property
    def native_value(self):
        return self.monitor.values.get(self.key)

    @property
    def extra_state_attributes(self):
        if self.key in EVAP_UNITS:
            return self.monitor.evap.details if self.key == "evap_mat" else None
        if self.key == "electric_w":
            return self.monitor.power_details
        if self.key == "reliability":
            return self.monitor.details
        if self.key == "errors":
            return {"reads": self.monitor.values["reads"]}
        period = self.key.rsplit("_", 1)[-1]
        if period in PERIODS:
            row = self.monitor.ledger.db[period]
            return {"period": row["key"], "heat_hours": round(row["heat_s"]/3600, 3),
                    "electric_hours": round(row["electric_s"]/3600, 3),
                    "matched_hours": round(row["matched_s"]/3600, 3)}
        return None
