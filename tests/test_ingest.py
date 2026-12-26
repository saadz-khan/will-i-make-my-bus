import glob, os, random, sys, tempfile, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "ingest"))
import boards, errors, feed, record, timetable

# Real files from the city, 24 December 2026: four arrived cut off, one whole. REPLAY=folder checks a whole recording.
DATA = os.environ.get("REPLAY", os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "feed"))
FILES = sorted(glob.glob(DATA + "/*tu_*.pb"), key=os.path.getsize)


class Table(timetable.Timetable):
    def __init__(self): self.trips = {"1": ("9", "DOWNTOWN"), "2": ("9", "DOWNTOWN"), "3": ("9", "DOWNTOWN")}; self.stops = {"100": "", "200": ""}; self.events = [(1000, "100", "1", 1), (1300, "100", "2", 1), (1600, "100", "3", 1)]; self._due = None


def snap(t, trips): return feed.Snapshot(t, trips)


def rows(out, stop):
    import json
    return json.loads(out[str(boards.group_of(stop))])["stops"][stop]


class Feed(unittest.TestCase):
    def test_every_real_cut_off_file_is_refused(self):
        bad = [f for f in FILES if os.path.getsize(f) % 4096 == 0]
        self.assertGreaterEqual(len(bad), 4)
        for f in bad:
            with self.assertRaises(feed.BadFeed): feed.decode(open(f, "rb").read())

    def test_random_cuts_never_pass_quietly(self):
        raw, r = open(FILES[-1], "rb").read(), random.Random(7)
        whole, slipped = feed.decode(raw), 0
        for _ in range(150):
            g = feed.Gate(); g.check(snap(1, whole.trips), 1e10)
            try: s = feed.decode(raw[:r.randrange(len(raw))])
            except feed.BadFeed: continue
            slipped += g.check(s, 1e10) is None
        self.assertEqual(slipped, 0)

    def test_random_bytes_only_raise_BadFeed(self):
        r = random.Random(3)
        for _ in range(3000):
            try: feed.decode(r.randbytes(r.randrange(200)))
            except feed.BadFeed: pass

    def test_gate(self):
        g, big, small = feed.Gate(), {str(i): ("", False, []) for i in range(100)}, {str(i): ("", False, []) for i in range(10)}
        self.assertIsNone(g.check(snap(10, big), 10))
        self.assertEqual(g.check(snap(10, big), 10), "not newer")
        self.assertIn("future", g.check(snap(9999, big), 10))
        for t in (11, 12, 13): self.assertIn("only 10", g.check(snap(t, small), 20))
        self.assertIsNone(g.check(snap(14, small), 20), "a real drop is believed after four reports")


class RightDay(unittest.TestCase):
    """The city's evening mistake: tonight's 19:04 bus is sent as tomorrow's 19:04."""
    def fixed(self, now, t, tid="1", due=100000):
        table = Table(); table.events = [(due, "100", "1", 1)]
        return feed.right_day(snap(now, {tid: ("9", False, [(1, "100", t, False)])}), table).trips[tid][2][0][2]

    def test_a_bus_stamped_with_tomorrow_is_moved_back(self):
        self.assertEqual(self.fixed(99000, 100120 + 86400), 100120)

    def test_right_times_are_left_alone(self):
        self.assertEqual(self.fixed(99000, 100120), 100120)
        self.assertEqual(self.fixed(99000, 0), 0, "no time given")

    def test_a_bus_just_after_midnight_is_not_pulled_into_yesterday(self):
        self.assertEqual(self.fixed(185000, 186400, due=100000), 186400)

    def test_nothing_moves_without_a_timetable_that_agrees(self):
        self.assertEqual(self.fixed(99000, 186520, tid="new"), 186520)
        self.assertEqual(self.fixed(99000, 100000 + 86400 + 4 * 3600), 100000 + 86400 + 4 * 3600)

    def test_the_rider_sees_it(self):
        table = Table(); s = feed.right_day(snap(900, {"1": ("9", False, [(1, "100", 1060 + 86400, False)])}), table)
        self.assertEqual([(r["t"], r["live"] > 0) for r in rows(boards.build(s, table, 900), "100") if r["trip"] == "1"], [(1060, True)])


class Showing(unittest.TestCase):
    def test_missing_buses_are_noticed(self):
        table = Table(); table.trips = {str(i): ("9", "") for i in range(600)}; table.events = [(1000 + i, "100" if i % 2 else "200", str(i), 1) for i in range(600)]
        all_there = {"0": b'"t":' * 580}
        self.assertGreater(boards.showing(all_there, table, 1000), 0.9)
        gone = boards.build(snap(1000, {str(i): ("9", False, [(1, "100", 1000 + i + 86400, False)]) for i in range(600)}), table, 1000)
        self.assertEqual(boards.showing(gone, table, 1000), 0, "every bus stamped with tomorrow")
        self.assertIsNone(boards.showing({}, Table(), 1000), "too few to judge")


class Recording(unittest.TestCase):
    def test_gaps_are_counted_and_normal_waits_are_not(self):
        every_30s = list(range(0, 7201, 30))
        self.assertEqual(record.missing(every_30s, 0, 7200), 0)
        self.assertEqual(record.missing([t for t in every_30s if not 1800 < t < 5400], 0, 7200), 60)
        self.assertEqual(record.missing([], 0, 7200), 120, "nothing recorded at all")

    def test_one_broken_feed_does_not_stop_the_others(self):
        class City:
            def __init__(self, which, timeout=8): self.which = which
            def get(self):
                if self.which in (record.run.BUSES, record.run.TIMETABLE): raise OSError("down")
                return b"feed"
        real, log, record.run.Source, record.run.log = record.run.Source, record.run.log, City, lambda **k: None
        try:
            with tempfile.TemporaryDirectory() as d:
                files, lost = record.record(d, record.time.time() + 1.5, wait=1); self.assertGreaterEqual(files, 1); self.assertEqual(lost, 0)
                kinds = {f[:2] for day in os.listdir(d) if day.startswith("20") for f in os.listdir(os.path.join(d, day))}; self.assertEqual(kinds, {"tu", "al"})
        finally: record.run.Source, record.run.log = real, log


class Situations(unittest.TestCase):
    def test_each_bus_gets_the_right_situation(self):
        t = Table(); t.trips["r"] = ("201", ""); t.events = [(1000, "a", "1", 1), (2000, "b", "1", 2), (87400, "a", "1", 1), (88400, "b", "1", 2)]
        k = lambda tid, when, now: errors.kind(t, tid, 2, "b", when, now)
        self.assertEqual([k("1", 2000, 900), k("1", 2030, 1100), k("1", 2100, 1100), k("1", 1900, 1100)], [errors.WAITING, errors.ON_TIME, errors.LATE, errors.AHEAD])
        self.assertEqual(k("1", 88500, 87500), errors.LATE, "tomorrow's run of the same trip is compared with tomorrow")
        self.assertEqual([k("r", 2000, 900), k("new", 2000, 900)], [errors.TRAIN, errors.UNKNOWN])


class Boards(unittest.TestCase):
    def test_live_beats_timetable_and_cancelled_disappears(self):
        out = boards.build(snap(990, {"1": ("9", False, [(1, "100", 1100, False)]), "2": ("9", True, [])}), Table(), 1000)
        self.assertEqual([(a["trip"], a["t"], a["live"]) for a in rows(out, "100")], [("1", 1100, errors.WAITING), ("3", 1600, 0)])

    def test_old_live_data_falls_back_to_the_timetable(self):
        out = boards.build(snap(1, {"1": ("9", False, [(1, "100", 1100, False)])}), Table(), 1000, live_ok=False)
        self.assertEqual([a["live"] for a in rows(out, "100")], [0, 0, 0])

    def test_groups_hold_every_stop_and_match_the_phone(self):
        out = boards.build(None, Table(), 1000)
        self.assertEqual(len(out), 512)
        self.assertEqual((boards.group_of("4341"), boards.group_of("9632")), (135, 135))

    def test_a_failed_write_keeps_the_old_file(self):
        with tempfile.TemporaryDirectory() as d:
            boards.publish(d, {"0": b"{}"}, 1, 1); before = open(d + "/boards.bin", "rb").read()
            with self.assertRaises(TypeError): boards.publish(d, {"0": "not bytes"}, 2, 2)
            self.assertEqual(open(d + "/boards.bin", "rb").read(), before)


if __name__ == "__main__": unittest.main()
