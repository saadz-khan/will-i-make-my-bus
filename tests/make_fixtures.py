"""Cuts a small, real morning out of a recording for the phone tests: a few routes, two moments. usage: GTFS RECORDING OUT"""
import datetime as dt, glob, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "ingest"))
import boards, feed, network, timetable
gtfs, rec, out = sys.argv[1:]
KEEP = {"201", "202", "20", "9", "3", "38", "65"}
real = timetable.Timetable
class Small(real):
    def __init__(self, path, day):
        super().__init__(path, day)
        self.events = [e for e in self.events if self.trips[e[2]][0] in KEEP]
timetable.Timetable = Small
table = Small(gtfs, dt.date(2026, 12, 24))
os.makedirs(out, exist_ok=True)
print(network.build(gtfs, out, table.day, table))
good = []
for f in sorted(glob.glob(rec + "/tu_*.pb")):
    try: good.append(feed.decode(open(f, "rb").read()))
    except feed.BadFeed: pass
for name, want in (("boards.bin", 0.35), ("later.bin", 0.45)):
    s = good[int(len(good) * want)]
    s = feed.Snapshot(s.as_of, {k: v for k, v in s.trips.items() if table.trips.get(k, ("",))[0] in KEEP})
    print(name, s.as_of, boards.publish(out, boards.build(s, table, s.as_of + 12), s.as_of, s.as_of + 12, name=name))
