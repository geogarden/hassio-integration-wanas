from datetime import datetime

from custom_components.wanas_community.accounting import ZONE
from custom_components.wanas_community.evaporation import Evaporation


def test_combo_drying_and_restart():
    db = {}
    monitor = Evaporation(db)
    start = datetime(2026, 12, 29, 19, tzinfo=ZONE).timestamp()
    for i in range(13):
        values = monitor.add(start + i * 300, True, 3, 120)
    assert values["evap_mat"] == "stable"
    assert values["evap_day"] == round(120.6 / 680, 5)
    assert values["evap_runtime_day"] == 1
    assert monitor.add(start + 3660, False, 2, 120)["evap_mat"] == "drying"
    for i in range(4):
        values = monitor.add(start + 3720 + i * 300, False, 0, 120)
    assert values["evap_mat"] == "dry"
    after = Evaporation(db).add(start + 4800, False, 2, 120)
    assert after["evap_day"] == values["evap_day"]
    assert "evap_power" not in after


def test_combo_calendar_and_gaps():
    monitor = Evaporation({})
    midnight = datetime(2027, 1, 1, tzinfo=ZONE).timestamp()
    monitor.add(midnight - 60, True, 3, 120)
    values = monitor.add(midnight + 60, True, 3, 120)
    for period in ("day", "month", "year"):
        assert values["evap_" + period] == round(120.6 / 60 / 680, 5)
    assert "evap_power" not in monitor.add(midnight + 90, True, 3, 0)
    assert "evap_power" not in monitor.add(midnight + 120, None, 3, 120)
    assert "evap_power" not in monitor.add(midnight + 150, True, None, None)


def test_pad_demand_and_valve_estimates():
    m = Evaporation({})
    p = dict(enabled=True, room=47, bath=70, bath_count=2, opened=45, closed=300, threshold=15, heater=True)
    t = datetime(2026, 12, 30, 8, tzinfo=ZONE).timestamp()

    def sample(dt, room=46, bath=40, on=True):
        return m.add(t + dt, on, 3, 120, p, (room, 42, bath), 14)

    sample(0)
    v = sample(345)
    assert m.details["heater_possible"]
    assert v["evap_valve_day"] == 0.0125
    assert v["evap_demand_day"] == round(345 / 3600, 5)
    assert sample(360, 47)["evap_mat"] == "drying"
    assert m.details["mode"] == "standby"
    assert sample(420, bath=71)["evap_dry_minutes"] == 1
    assert m.details["mode"] == "blocked"
    sample(450, bath=None)
    assert m.details["mode"] == "unknown"
    sample(480, on=False)
    assert m.details["mode"] == "disabled"
