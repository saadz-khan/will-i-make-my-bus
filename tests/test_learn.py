import collections, os, sys, unittest
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path[:0] = [os.path.join(R, "model"), os.path.join(R, "ingest")]
import errors, feed, learn

T = 1_800_000_000


def snap(now, *trips):
    return feed.Snapshot(now, {tid: ("r", False, [(seq, stop, t, False) for seq, stop, t in stops]) for tid, stops in trips})


class Learn(unittest.TestCase):
    def test_a_late_bus_counts_as_late(self):
        w = learn.Watcher()
        w.add(snap(T, ("a", [(1, "s", T + 600)])))                 # 10 minutes ahead it says T+600
        for i in range(1, 24):
            w.add(snap(T + 30 * i, ("a", [(1, "s", T + 700)])))    # it slips by 100 s
        w.add(snap(T + 720, ("b", [(1, "s", T + 900)])))           # gone after it was due: it came
        (tid, seq, stop, actual, preds, _), = [d for d in w.done if d[0] == "a"]
        self.assertEqual(actual - preds[10][1], 100)

    def test_a_bus_that_vanishes_early_is_a_failure(self):
        w = learn.Watcher()
        w.add(snap(T, ("a", [(1, "s", T + 600)])))
        for i in range(1, 26):
            w.add(snap(T + 30 * i, ("b", [(1, "s", T + 900)])))
        self.assertIsNone(w.done[0][3])

    def test_a_train_that_drops_out_and_comes_back_did_come(self):
        w = learn.Watcher()
        w.add(snap(T, ("a", [(1, "s", T + 600)])))
        for i in range(1, 24):
            w.add(snap(T + 30 * i, *([] if i in (3, 4) or i > 20 else [("a", [(1, "s", T + 610)])]), ("b", [(1, "s", T + 9000)])))
        self.assertEqual([(d[0], d[3]) for d in w.done], [("a", T + 610)])

    def test_our_own_gap_counts_as_nothing(self):
        w = learn.Watcher()
        w.add(snap(T, ("a", [(1, "s", T + 100)])))
        w.add(snap(T + 1000, ("b", [(1, "s", T + 2000)])))
        self.assertEqual(w.done, [])

    def test_old_files_are_ignored(self):
        w = learn.Watcher()
        w.add(snap(T, ("a", [(1, "s", T + 600)])))
        w.add(snap(T - 60, ("b", [(1, "s", T + 600)])))
        self.assertEqual(list(w.open), [("a", 1, "s")])

    def test_days_add_up_to_the_same_curve(self):
        one, two = collections.Counter({0: 200, 60: 200}), collections.Counter({-30: 400})
        merged = learn.add(learn.add({}, {"5": [one, 1]}), {"5": [two, 3]})
        self.assertEqual(learn.fit(merged)["5"], learn.curve(one + two, 4))
        self.assertEqual(learn.curve(one + two, 4)["q"][0], -30)
        self.assertEqual(len(learn.curve(one, 0)["q"]), len(learn.GRID))


    def day(self, spread, n=900, past=None, days=0, share=1.0):
        """A learner that has just seen n finished predictions, `share` of them this wrong."""
        w = errors.Learner(None, past, days); w.last = T + 3000
        for i in range(n):
            late = round((i / n - 0.5) * 2 * spread)
            w.done.append(("t", i, "s", T + 600 + late, {10: (T, T + 600, errors.ON_TIME)}, T + 700))
        return w

    def test_a_bad_day_widens_the_curves_within_hours(self):
        calm = self.day(60); calm.digest(); past = calm.today
        usual, _ = self.day(60, past=learn.add({}, past), days=20).leads()
        rough, today = self.day(180, past=learn.add({}, past), days=20).leads()
        self.assertGreater(today["early"], 1.1)
        self.assertLess(rough["3/10"]["q"][errors.LOW], 1.8 * usual["3/10"]["q"][errors.LOW])  # more negative: leaves more room

    def test_a_good_day_never_makes_us_careless(self):
        rough = self.day(180); rough.digest()
        _, today = self.day(20, past=rough.today, days=20).leads()
        self.assertGreaterEqual(today["early"], 1); self.assertGreaterEqual(today["late"], 1)

    def test_few_days_seen_means_extra_room(self):
        one, many = self.day(60, days=1).leads()[1], self.day(60, days=27).leads()[1]
        self.assertGreater(one["early"], many["early"])

    def test_rare_situations_borrow_from_all_buses(self):
        err = {"3/10": [collections.Counter({0: 400}), 0], "4/10": [collections.Counter({-60: 20}), 0], "1/10": [collections.Counter({500: 900}), 0]}
        c = learn.fit(err); self.assertNotIn("4/10", c); self.assertEqual(c["10"]["n"], 420, "trains never count as buses"); self.assertIs(errors.pick(c, 4, 10), c["10"])

    def test_a_restart_keeps_what_today_taught(self):
        import json
        w = self.day(90); before, _ = w.leads(); again = errors.Learner(None); again.restore(json.loads(json.dumps(w.save())), T + 3100)
        self.assertEqual(json.dumps(again.leads()[0]), json.dumps(before))


if __name__ == "__main__":
    unittest.main()
