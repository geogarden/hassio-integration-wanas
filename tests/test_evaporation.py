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
