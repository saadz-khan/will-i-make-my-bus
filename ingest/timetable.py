"""The printed timetable for one day: what we answer with when live data is missing."""
import bisect
import csv
import datetime as dt
import io
import zipfile
from zoneinfo import ZoneInfo

TZ = "America/Edmonton"


def check_clock_rules():
    """Alberta stays at UTC-6 since 2026. Refuse to start with older rules: every time would be an hour off."""
    off = dt.datetime(2026, 12, 15, 12, tzinfo=ZoneInfo(TZ)).utcoffset()
    if off != dt.timedelta(hours=-6):
        raise SystemExit(f"Old time zone rules on this machine ({TZ} is {off} in December 2026). Update tzdata.")


def _rows(z, name):
    return csv.DictReader(io.TextIOWrapper(z.open(name), encoding="utf-8-sig"))


class Timetable:
    def __init__(self, path, day: dt.date):
        self.day = day
        z = zipfile.ZipFile(path)
        services = {}
        for d in (day, day - dt.timedelta(days=1)):  # yesterday's late trips run past midnight
            on = {r["service_id"] for r in _rows(z, "calendar.txt")
                  if r[d.strftime("%A").lower()] == "1" and r["start_date"] <= d.strftime("%Y%m%d") <= r["end_date"]}
            for r in _rows(z, "calendar_dates.txt"):
                if r["date"] == d.strftime("%Y%m%d"):
                    (on.add if r["exception_type"] == "1" else on.discard)(r["service_id"])
            services[d] = on
        routes = {r["route_id"]: r["route_short_name"] for r in _rows(z, "routes.txt")}
        self.trips, days = {}, {}
        for r in _rows(z, "trips.txt"):
            self.trips[r["trip_id"]] = (routes.get(r["route_id"], "?"), r["trip_headsign"].strip())
            ds = [d for d, s in services.items() if r["service_id"] in s]
            if ds:
                days[r["trip_id"]] = ds
        self.stops = {r["stop_id"]: r["stop_name"] for r in _rows(z, "stops.txt")}
        base = {d: (dt.datetime(d.year, d.month, d.day, 12, tzinfo=ZoneInfo(TZ)) - dt.timedelta(hours=12)).timestamp()
                for d in services}
        t0 = base[day]
        out = []
        f = csv.reader(io.TextIOWrapper(z.open("stop_times.txt"), encoding="utf-8-sig"))
        next(f)
        for c in f:
            for d in days.get(c[0], ()):
                h, m, s = c[1].split(":")
                t = int(base[d]) + int(h) * 3600 + int(m) * 60 + int(s)
                if t >= t0 - 3600:
                    out.append((t, c[3], c[0], int(c[4])))
        out.sort()
        self.events, self._due, self._start = out, None, None

    def window(self, a, b):
        i = bisect.bisect_left(self.events, (a,))
        j = bisect.bisect_left(self.events, (b,))
        return self.events[i:j]

    def _index(self):
        self._due, self._start, first = {}, {}, {}
        for t, stop, tid, seq in self.events:
            self._due.setdefault((tid, seq, stop), []).append(t)
            first[tid] = min(seq, first.get(tid, seq))
        for (tid, seq, _), ts in self._due.items():
            if seq == first[tid]:
                self._start[tid] = ts

    def due(self, tid, seq, stop, near):
        """When the timetable wanted this bus here. The same trip runs on many days, so take the closest."""
        if self._due is None:
            self._index()
        ts = self._due.get((tid, seq, stop))
        return min(ts, key=lambda x: abs(x - near)) if ts else None

    def start(self, tid, near):
        if self._due is None:
            self._index()
        ts = [t for t in self._start.get(tid, ()) if t <= near + 60]
        return max(ts) if ts else None
