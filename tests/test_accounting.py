"""Accounting at tariff and calendar boundaries."""
import json
from datetime import datetime

import pytest

from custom_components.wanas_community.accounting import ZONE, Ledger, ReadStats, offpeak


def test_new_year_and_restart():
    ledger = Ledger()
    t = datetime(2026, 1, 1, tzinfo=ZONE).timestamp()
    ledger.add(t-60, 900, 90, (1, .5))
    for row in ledger.add(t+60, 900, 90, (1, .5)):
        assert row["heat"] == pytest.approx(.015)
        assert row["electric"] == pytest.approx(.0015)
        assert row["cost"] == pytest.approx(.00075)
    new = Ledger()
    new.db = json.loads(json.dumps(ledger.db))
    assert new.add(t+90, 600, 100, (1, .5))[0]["heat"] == pytest.approx(.015)


def test_g12w_split_and_missing():
    ledger = Ledger()
    t = datetime(2026, 12, 28, 13, tzinfo=ZONE).timestamp()
    ledger.add(t-180, 600, 100, (1.299, .649))
    row = ledger.add(t+180, 600, 100, (1.299, .649))[0]
    assert row["cost"] == pytest.approx(.005*(1.299+.649))
    ledger.add(t+240, None, 100, (1, .5))
    ledger.add(t+1200, 1000, 100, (1, .5))
    assert row["matched_s"] == 360 and row["electric_s"] == 420
    assert offpeak(datetime(2026, 12, 24, 10, tzinfo=ZONE))
    assert offpeak(datetime(2026, 12, 27, 10, tzinfo=ZONE))


def test_modbus_window():
    stats = ReadStats()
    for _ in range(2):
        assert stats.trace(True, b"data") == b"data"
    stats.record(0, True, 50)
    stats.record(60, False, 120)
    assert stats.summary(60) == dict(reads=2, errors=1, latency=50, retries=1, recovered=1, quality=50)
    restored = ReadStats()
    restored.rows = json.loads(json.dumps(stats.rows))
    assert restored.summary(86400)["reads"] == 1
    assert restored.summary(86460)["reads"] == 0
