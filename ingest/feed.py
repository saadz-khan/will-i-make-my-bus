"""Read the city's live feed (GTFS-Realtime) strictly. A cut-off file is an error, never 'fewer buses'."""
from dataclasses import dataclass, field


class BadFeed(Exception):
    pass


def _varint(b, i):
    k = s = 0
    while True:
        c = b[i]
        i += 1
        k |= (c & 127) << s
        s += 7
        if c < 128:
            return k, i
        if s > 63:
            raise BadFeed("bad number")


def fields(b):
    i, n = 0, len(b)
    while i < n:
        k, i = _varint(b, i)
        f, w = k >> 3, k & 7
        if f == 0:
            raise BadFeed("bad field")
        if w == 0:
            v, i = _varint(b, i)
        elif w == 2:
            l, i = _varint(b, i)
            if i + l > n:
                raise BadFeed("cut off")
            v = b[i:i + l]
            i += l
        elif w == 5 or w == 1:
            l = 4 if w == 5 else 8
            if i + l > n:
                raise BadFeed("cut off")
            v = b[i:i + l]
            i += l
        else:
            raise BadFeed("bad type")
        yield f, v


@dataclass
class Snapshot:
    as_of: int
    trips: dict = field(default_factory=dict)  # trip_id -> (route_id, cancelled, [(seq, stop_id, time, skipped)])

    @property
    def size(self):
        return len(self.trips)


def decode(raw: bytes) -> Snapshot:
    """Raises BadFeed on anything incomplete."""
    try:
        return _decode(raw)
    except (IndexError, UnicodeDecodeError, TypeError, ValueError, AttributeError) as e:
        raise BadFeed(type(e).__name__) from e


def _decode(raw):
    as_of, trips = 0, {}
    for f, v in fields(raw):
        if f == 1:
            as_of = dict(fields(v)).get(3, 0)
        elif f == 2:
            upd = dict(fields(v)).get(3)
            if upd is None:
                continue
            trip, stops = {}, []
            for g, x in fields(upd):
                if g == 1:
                    trip = dict(fields(x))
                elif g == 2:
                    d = dict(fields(x))
                    t = 0
                    for ev in (2, 3):  # arrival, then departure
                        if ev in d and not t:
                            t = dict(fields(d[ev])).get(2, 0)
                    stops.append((d.get(1, 0), d.get(4, b"").decode(), t, d.get(5, 0) == 1))
            tid = trip.get(1, b"").decode()
            if tid:
                trips[tid] = (trip.get(5, b"").decode(), trip.get(4, 0) == 3, stops)
    if not as_of:
        raise BadFeed("no time stamp")
    return Snapshot(as_of, trips)


DAY = 86400


def right_day(s: Snapshot, table) -> Snapshot:
    """From midnight in London (6 pm here) the city stamps tonight's buses with tomorrow's date. Seen 25 December 2026.
    A time half a day or more away moves by whole days, but only if that lands within 3 hours of this very bus's timetable."""
    for tid, (route, cancelled, stops) in s.trips.items():
        for i, (seq, stop, t, skipped) in enumerate(stops):
            move = round((t - s.as_of) / DAY) * DAY if t else 0
            if move:
                due = table.due(tid, seq, stop, t - move)
                if due and abs(t - move - due) < 3 * 3600:
                    stops[i] = (seq, stop, t - move, skipped)
    return s


class Gate:
    """Decides whether a decoded snapshot may replace the last good one."""

    def __init__(self, min_ratio=0.6, patience=4, max_future=120):
        self.last = None
        self.min_ratio, self.patience, self.max_future = min_ratio, patience, max_future
        self.doubts = 0

    def check(self, s: Snapshot, now: float):
        if s.as_of > now + self.max_future:
            return "from the future"
        if self.last and s.as_of <= self.last.as_of:
            return "not newer"
        if self.last and s.size < self.min_ratio * self.last.size:
            self.doubts += 1
            if self.doubts < self.patience:  # a real drop keeps being reported, a glitch does not
                return f"only {s.size} trips, had {self.last.size}"
        self.doubts = 0
        self.last = s
        return None
