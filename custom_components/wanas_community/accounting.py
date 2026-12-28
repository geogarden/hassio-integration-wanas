"""Local read diagnostics and measured energy intervals, independent of HA."""
from datetime import datetime
from math import isfinite
from zoneinfo import ZoneInfo

from dateutil.easter import easter

ZONE = ZoneInfo("Europe/Warsaw")
HOLIDAYS = {(1, 1), (1, 6), (5, 1), (5, 3), (8, 15), (11, 1), (11, 11), (12, 25), (12, 26)}
PERIODS = ("day", "month", "year")


def offpeak(at):
    day = at.date()
    return (at.hour < 6 or 13 <= at.hour < 15 or at.hour >= 22
            or day.weekday() >= 5 or (day.month, day.day) in HOLIDAYS
            or (day.year >= 2025 and (day.month, day.day) == (12, 24))
            or (day - easter(day.year)).days in (1, 60))


def periods(db, at):
    for name, fmt in zip(PERIODS, ("%Y-%m-%d", "%Y-%m", "%Y")):
        key = at.strftime(fmt)
        if db.get(name, {}).get("key") != key:
            db[name] = dict(key=key, heat=0., electric=0., cost=0., matched_heat=0.,
                            matched_electric=0., heat_s=0., electric_s=0., matched_s=0.)
        yield db[name]


class Ledger:
    """Never interpolate across outages or restarts. Split intervals at local tariff boundaries."""

    def __init__(self):
        self.db = {}
        self.last = None

    def add(self, ts, heat, electric, prices):
        if electric is not None and (not isfinite(electric) or electric < 0):
            electric = None
        previous = self.last
        self.last = ts, heat, electric
        if previous and 0 < ts - previous[0] <= 600:
            start, old_heat, old_electric = previous
            a = start
            while a < ts:
                b = min(ts, (int(a) // 3600 + 1) * 3600)
                at = datetime.fromtimestamp(a, ZONE)
                fraction = ((a + b) / 2 - start) / (ts - start)

                def integrate(old, new):
                    if old is None or new is None:
                        return None
                    return (old + (new - old) * fraction) * (b - a) / 3600000

                q, e = integrate(old_heat, heat), integrate(old_electric, electric)
                for row in periods(self.db, at):
                    if q is not None:
                        row["heat"] += q
                        row["heat_s"] += b - a
                    if e is not None:
                        row["electric"] += e
                        row["electric_s"] += b - a
                        row["cost"] += e * prices[int(offpeak(at))]
                    if e is not None and q is not None:
                        row["matched_heat"] += q
                        row["matched_electric"] += e
                        row["matched_s"] += b - a
                a = b
        return list(periods(self.db, datetime.fromtimestamp(ts, ZONE)))


class ReadStats:
    """One logical FC03 per operation. Count repeat transmissions separately."""

    def __init__(self):
        self.rows = {}
        self.frames = 0

    def trace(self, sending, packet):
        if sending:
            self.frames += 1
        return packet

    def record(self, ts, ok, ms):
        row = self.rows.setdefault(str(int(ts // 60)), [0, 0, 0., 0, 0])
        row[0] += 1
        row[1] += int(not ok)
        row[2] += ms if ok else 0
        row[3] += max(0, self.frames - 1)
        row[4] += int(ok and self.frames > 1)
        self.frames = 0

    def summary(self, ts):
        minute = int(ts // 60)
        for key in list(self.rows):
            if not minute - 1440 < int(key) <= minute:
                del self.rows[key]
        total, errors, ms, retries, recovered = map(sum, zip([0]*5, *self.rows.values()))
        good = total - errors
        return dict(reads=total, errors=errors, retries=retries, recovered=recovered,
                    quality=round(100 * good / total, 3) if total else None,
                    latency=round(ms / good, 2) if good else None)
