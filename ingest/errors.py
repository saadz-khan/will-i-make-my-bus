"""How wrong are the city's predictions? Watches them, sees what each bus then did, and keeps score.

A prediction counts as a failure if the bus vanished before it was due and never came back. Trains drop out of the feed
for a minute all the time (943 of 974 came back, 24 December). A gap in our own recording counts as nothing.
Errors depend on the situation, so each has its own curve. Every 10 minutes we also compare the last two hours with
what the curves claimed, and stretch them if today is worse: a holiday or a snowstorm must not wait for tonight.
"""
import collections

LEADS = (2, 5, 10, 15, 20, 30, 45, 60)
GRID = (0, 1, 2.5, 5, 7.5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 75, 80, 85, 90, 92.5, 95, 97.5, 99, 100)
LOW, HIGH = GRID.index(5), GRID.index(95)
GAP = 240       # longer than this between good files means we were not watching
ENOUGH = 300    # fewer than this and a curve borrows from all buses
RECENT = 7200   # "today" means the last two hours
TRAINS = ("201", "202")
TRAIN, WAITING, ON_TIME, LATE, AHEAD, UNKNOWN = 1, 2, 3, 4, 5, 6  # 0 = printed timetable only


def kind(table, tid, seq, stop, t, now):
    if table.trips.get(tid, ("",))[0] in TRAINS:
        return TRAIN
    due, start = table.due(tid, seq, stop, t), table.start(tid, t)
    if due is None or start is None:
        return UNKNOWN
    if now < start:
        return WAITING       # hardly ever leaves early
    return LATE if t - due > 60 else AHEAD if t - due < -60 else ON_TIME  # late ones catch up


class Watcher:
    """Feed it snapshots in order. Keeps a little per stop, so days of recording fit in memory."""

    def __init__(self, table=None):
        self.table, self.open, self.last, self.start = table, {}, None, None  # open: (trip, seq, stop) -> (due, predictions, missing?)
        self.done = []  # (trip, seq, stop, actual or None, {lead: (made_at, predicted, kind)}, closed_at)

    def _vanished(self, key, now):
        tm, preds, missing = self.open[key]
        if not missing and tm <= now + 120:
            actual = min(tm, now) if tm > now + 30 else tm  # it came
        elif now > tm + 120:
            actual = None                                   # it was due, and never came back
        else:
            self.open[key] = (tm, preds, True)              # wait: most come back
            return
        del self.open[key]
        self.done.append((*key, actual, preds, now))

    def add(self, s):
        if self.last and s.as_of <= self.last:
            return
        if self.last and s.as_of - self.last > GAP:
            self.open.clear()
        self.start = self.start or s.as_of
        now, seen = s.as_of, set()
        for tid, (_, cancelled, stops) in s.trips.items():
            for seq, stop, t, skipped in stops:
                if not t or skipped or cancelled:
                    continue
                key = (tid, seq, stop)
                seen.add(key)
                _, preds, _ = self.open.get(key) or (0, {}, False)
                for L in LEADS:
                    if L not in preds and abs((t - now) - L * 60) <= 25:
                        preds[L] = (now, t, kind(self.table, tid, seq, stop, t, now) if self.table else UNKNOWN)
                self.open[key] = (t, preds, False)
        for key in [k for k in self.open if k not in seen]:
            self._vanished(key, now)
        self.last = now


def at_quantiles(items, n):
    """items: sorted (seconds late, how often)."""
    out, seen, want = [], 0, [min(n - 1, int(p / 100 * n)) for p in GRID]
    for e, k in items:
        seen += k
        while len(out) < len(want) and want[len(out)] < seen:
            out.append(e)
    return out


def curve(errors, gone):
    n = sum(errors.values())
    return {"gone": round(gone / max(1, gone + n), 4), "n": n + gone, "q": at_quantiles(sorted(errors.items()), n)}


def note(err, key, late):
    c = err.setdefault(key, [collections.Counter(), 0])
    if late is None:
        c[1] += 1
    else:
        c[0][late] += 1


def add(a, b):
    for k, (c, g) in b.items():
        x = a.setdefault(k, [collections.Counter(), 0])
        x[0].update(c)
        x[1] += g
    return a


def fit(err):
    """Each situation's own curve where there is enough to go on, and one for all buses to borrow from."""
    every = {}
    for k, (c, g) in err.items():
        what, _, lead = k.partition("/")
        if lead and what != str(TRAIN):
            add(every, {lead: [c, g]})
    return {k: curve(c, g) for k, (c, g) in {**every, **err}.items() if sum(c.values()) >= ENOUGH}


def pick(leads, k, lead):
    return leads.get(f"{k}/{lead}") or leads.get(str(lead))


class Learner(Watcher):
    """The watcher, plus what today has taught us. `past` is the sum of that many earlier `days`."""

    def __init__(self, table, past=None, days=0):
        super().__init__(table)
        self.days = days
        self.past, self.today = past or {}, {}
        self.waiting, self.recent = [], collections.deque()

    def digest(self):
        """An error counts once 15 minutes have passed since the bus was due. Sooner, slow buses would be missing."""
        for *_, actual, preds, _ in self.done:
            self.waiting += [(made + L * 60 + 900, k, L, None if actual is None else actual - t) for L, (made, t, k) in preds.items()]
        self.done = []
        ready = sorted((x for x in self.waiting if x[0] <= self.last), key=lambda x: x[0])
        self.waiting = [x for x in self.waiting if x[0] > self.last]
        for x in ready:
            note(self.today, f"{x[1]}/{x[2]}", x[3])
            self.recent.append(x)
        while self.recent and self.recent[0][0] < self.last - RECENT:
            self.recent.popleft()

    def leads(self):
        """-> (curves, how today compares) or (None, None) when there is nothing to go on yet."""
        if self.last:
            self.digest()
        curves = fit(add(add({}, self.past), self.today))
        if not any(k.isdigit() for k in curves):
            return None, None
        tails, gone = {}, [0, 0]
        for _, k, L, e in self.recent:
            c = pick(curves, k, L)
            if not c or k == TRAIN:
                continue
            gone[e is None] += 1
            if e is not None:
                lo, hi = c["q"][LOW], c["q"][HIGH]
                x = (e / lo if e < 0 and lo < -15 else 0, e / hi if e > 0 and hi > 15 else 0)
                for g in (k, 0):  # its own situation, and all buses together
                    tails.setdefault(g, []).append(x)
        least = 1 + 0.5 / (self.days + 1)  # days differ, and we have seen only a few
        worst = lambda xs: round(min(3, max(least, sorted(xs)[int(0.95 * len(xs))])), 2)
        stretch = {g: [worst([x[0] for x in xs]), worst([x[1] for x in xs])] for g, xs in tails.items() if len(xs) >= ENOUGH}
        every = stretch.get(0, [round(least, 2)] * 2)
        today = {"n": len(tails.get(0, ())), "early": every[0], "late": every[1]}
        for name, c in curves.items():
            if name.startswith(("timetable", f"{TRAIN}/")):
                continue
            early, late = stretch.get(int(name[0]), every) if "/" in name else every
            c["q"] = [round(x * (early if x < 0 else late)) for x in c["q"]]
            if sum(gone) >= ENOUGH:
                c["gone"] = max(c["gone"], round(gone[1] / sum(gone), 4))
        return curves, today

    def save(self):
        return {"last": self.last, "today": {k: [dict(c), g] for k, (c, g) in self.today.items()}, "waiting": self.waiting, "recent": list(self.recent)}

    def restore(self, x, now):
        """After a restart: keep what today taught us, but not half-watched buses."""
        if now - x["last"] < 6 * 3600:
            self.last, self.today = x["last"], load(x["today"])
            self.waiting, self.recent = [tuple(w) for w in x["waiting"]], collections.deque(tuple(r) for r in x["recent"])


def load(err):
    return {k: [collections.Counter({int(e): n for e, n in c.items()}), g] for k, (c, g) in err.items()}
