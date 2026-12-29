"""Read-only COMBO estimates. No evidence of evaporation from temperature alone."""
from collections import deque
from math import isfinite

from .accounting import Ledger
from .recovery import AIR_HEAT_CAPACITY

UNITS = {"evap_power": "W", "evap_rate": "L/h", "evap_day": "L",
         "evap_month": "L", "evap_year": "L", "evap_energy_day": "kWh",
         "evap_runtime_day": "h", "evap_mat": None, "evap_off_minutes": "min"}
STATES = ["dry", "wetting", "stable", "drying", "uncertain"]
WH_PER_L = 680


class Evaporation:
    """Track only observed intervals. No interpolation across reloads."""
    def __init__(self, saved):
        self.ledger = Ledger()
        self.ledger.db = saved.setdefault("evaporation_v1", {})
        self.history = deque()
        self.previous = self.off_at = self.last = None
        self.wet = False
        self.details = {}

    def add(self, now, on, gap, flow):
        if self.last is not None and not 0 < now - self.last <= 600:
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
                stable = (full and min(x[1] for x in hist) > 0.3
                          and max(x[1] for x in hist)-min(x[1] for x in hist) <= 0.3
                          and max(x[2] for x in hist) <= 1.1 * min(x[2] for x in hist))
                result["evap_mat"] = ("stable" if stable else "wetting") if on else "drying"
        else:
            self.history.clear()
        if power is not None:
            result.update(evap_power=round(power, 1), evap_rate=round(power / WH_PER_L, 4))
        # Ledger integrates W to kWh. A 1000 W indicator integrates to hours ON.
        rows = self.ledger.add(now, power, None if on is None else 1000 * int(on), (0, 0))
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
                        "humidifier_on": on}
        return result
