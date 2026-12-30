"""Read-only COMBO estimates. No evidence of evaporation from temperature alone."""
from collections import deque
from datetime import datetime
from math import isfinite

from .accounting import ZONE, Ledger
from .recovery import AIR_HEAT_CAPACITY

UNITS = {"evap_demand_day": "h", "evap_valve_day": "h", "evap_dry_minutes": "min", "evap_power": "W", "evap_rate": "L/h", "evap_day": "L",
         "evap_month": "L", "evap_year": "L", "evap_energy_day": "kWh",
         "evap_runtime_day": "h", "evap_mat": None, "evap_off_minutes": "min"}
STATES = ["dry", "wetting", "stable", "drying", "uncertain"]
WH_PER_L = 680


class Evaporation:
    """Track only observed intervals. No interpolation across reloads."""
    def __init__(self, saved):
        self.ledger = Ledger()
        self.ledger.db = saved.setdefault("evaporation_v1", {})
        self.timing = Ledger()
        self.timing.db = saved.setdefault("pad_timing_v1", {})
        self.drying_since = None
        self.history = deque()
        self.reference = self.deviation_since = None
        self.previous = self.off_at = self.last = None
        self.wet = False
        self.details = {}

    def add(self, now, on, gap, flow, settings=None, rh=(), before=None):
        opts = settings or {}
        enabled = on
        mode = "legacy"
        if opts.get("enabled"):
            count = opts["bath_count"]
            samples = rh[:1 + count]
            mode = "unknown"
            if on is False:
                mode = "disabled"
            elif on and len(samples) == count + 1 and all(v is not None and 0 < v <= 100 for v in samples):
                if any(v > opts["bath"] for v in samples[1:]):
                    mode = "blocked"
                else:
                    mode = "demand" if samples[0] < opts["room"] else "standby"
            on = None if mode == "unknown" else mode == "demand"
            duty = opts["opened"] / (opts["opened"] + opts["closed"])
            signal = None if on is None else 1000 * int(on)
            timing = self.timing.add(now, signal, None if signal is None else signal * duty, (0, 0))[0]

        if self.last is not None and not 0 < now - self.last <= 600:
            self.drying_since = None
            self.previous = self.off_at = None
            self.wet = False
            self.history.clear()
        self.last = now
        if on is None or on != self.previous:
            self.history.clear()
            self.off_at = now if on is False and self.previous is True else None
        self.previous = on
        if on is None:
            self.wet = False
        if self.off_at is not None and now - self.off_at > 6 * 3600:
            self.wet = False
        result = {"evap_mat": "uncertain"}
        if self.off_at is not None:
            result["evap_off_minutes"] = int((now - self.off_at) / 60)
        power = None
        valid = (on is not None and gap is not None and isfinite(gap)
                 and flow is not None and isfinite(flow) and flow > 0 and gap >= -0.3)
        if not valid or not on or not self.history or gap <= 0.3:
            self.reference = self.deviation_since = None
        if valid:
            hist = self.history
            hist.append((now, gap, flow))
            while len(hist) > 1 and hist[1][0] <= now - 900:
                hist.popleft()
            full = now - hist[0][0] >= 900 and len(hist) >= 4
            if gap <= 0.3:
                power = 0.
                if on:
                    result["evap_mat"] = "wetting"
                elif full and max(x[1] for x in hist) <= 0.3:
                    self.wet = False
                    result["evap_mat"] = "dry"
            elif on or self.wet:
                self.wet = True
                power = AIR_HEAT_CAPACITY * flow * gap
                if on and self.reference is None and full:
                    gaps = [x[1] for x in hist]
                    flows = [x[2] for x in hist]
                    if (min(gaps) > 0.3 and round(max(gaps) - min(gaps), 6) <= 0.3
                            and max(flows) <= 1.1 * min(flows)):
                        self.reference = sum(gaps) / len(hist), sum(flows) / len(hist)
                if self.reference is not None:
                    ref_gap, ref_flow = self.reference
                    if abs(gap - ref_gap) <= 0.500001 and abs(flow - ref_flow) <= 0.15 * ref_flow:
                        self.deviation_since = None
                    elif self.deviation_since is None:
                        self.deviation_since = now
                    elif now - self.deviation_since >= 120:
                        self.reference = self.deviation_since = None
                result["evap_mat"] = ("stable" if self.reference else "wetting") if on else "drying"
        else:
            self.history.clear()
        if power is not None:
            result.update(evap_power=round(power, 1), evap_rate=round(power / WH_PER_L, 4))
        # Ledger integrates W to kWh. A 1000 W indicator integrates to hours ON.
        rows = self.ledger.add(now, power, None if enabled is None else 1000 * int(enabled), (0, 0))
        day = rows[0]
        if day["electric_s"]:
            result["evap_runtime_day"] = round(day["electric"], 4)
        if day["heat_s"]:
            result["evap_energy_day"] = round(day["heat"], 5)
        for key, row in zip(("day", "month", "year"), rows):
            if row["heat_s"]:
                result["evap_" + key] = round(row["heat"] * 1000 / WH_PER_L, 5)
        self.details = {"estimated": True, "wh_per_l": WH_PER_L,
                        "coverage_hours_today": round(day["heat_s"]/3600, 3),
                        "humidifier_on": enabled}
        if mode != "legacy":
            self.details.update(mode=mode, settings=opts, rh=list(rh),
                                heater_possible=bool(on and opts["heater"] and before is not None
                                                     and before < opts["threshold"]))
            midnight = datetime.fromtimestamp(now, ZONE).replace(hour=0, minute=0, second=0, microsecond=0)
            elapsed = now - midnight.timestamp()
            self.details.update(demand_coverage_seconds_today=round(timing["heat_s"]),
                                demand_unobserved_seconds_today=round(max(0, elapsed - timing["heat_s"])),
                                thermal_unobserved_seconds_today=round(max(0, elapsed - day["heat_s"])))
            if timing["heat_s"]:
                result.update(evap_demand_day=round(timing["heat"], 5),
                              evap_valve_day=round(timing["electric"], 5))
            if result["evap_mat"] == "drying":
                if self.drying_since is None:
                    self.drying_since = now
            else:
                self.drying_since = None
            if self.drying_since is not None:
                result["evap_dry_minutes"] = int((now - self.drying_since) / 60)
        return result
