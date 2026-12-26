"""The collector. One per city. Two can run at once: both publish the same answer, so a second copy is a safe spare.

  live:    python run.py --gtfs FILE.zip --out DIR --record DIR
  replay:  python run.py --gtfs FILE.zip --out DIR --replay DIR --speed 10
"""
import argparse
import datetime as dt
import glob
import gzip
import json
import os
import time
import urllib.error
import urllib.request
from zoneinfo import ZoneInfo

import boards
import errors
import feed
import network
import timetable

CITY = os.environ.get("CITY_URL", "https://data.calgary.ca/download/%s/application%%2Foctet-stream")
TRIPS, BUSES, ALERTS, TIMETABLE = "gs4m-mdc2", "am7c-qe3u", "jhgn-ynqj", "npk7-z3bj"
DEAD_AFTER = 300  # live data older than this is no better than the timetable


def log(**k):
    print(json.dumps({"at": int(time.time()), **k}), flush=True)


class Source:
    def __init__(self, feed_id, timeout=8):
        self.url, self.timeout, self.etag = CITY % feed_id, timeout, None

    def get(self):
        q = urllib.request.Request(self.url, headers={"User-Agent": "willimakeit/0.1"})
        if self.etag:
            q.add_header("If-None-Match", self.etag)
        try:
            with urllib.request.urlopen(q, timeout=self.timeout) as r:
                raw = r.read()
                self.etag = r.headers.get("ETag")
                return raw
        except urllib.error.HTTPError as e:
            if e.code == 304:
                return None
            raise


def newer_timetable(path, src):
    """The city replaces the timetable every few weeks. Take a new one only if it opens and covers today."""
    raw = src.get()
    if raw is None:
        return False
    tmp = path + ".new"
    with open(tmp, "wb") as f:
        f.write(raw)
    day = dt.datetime.now(ZoneInfo(timetable.TZ)).date()
    if not timetable.Timetable(tmp, day).events:
        raise ValueError("new timetable has nothing for today")
    os.replace(tmp, path)
    return True


def keep(folder, name, t, raw):
    d = os.path.join(folder, dt.datetime.fromtimestamp(t, ZoneInfo(timetable.TZ)).date().isoformat())
    os.makedirs(d, exist_ok=True)
    tmp = os.path.join(d, f".{name}")
    with gzip.open(tmp, "wb", 6) as f:
        f.write(raw)
    os.replace(tmp, os.path.join(d, f"{name}_{int(t)}.pb.gz"))


class Mind:
    """Learns while we answer. If it breaks, riders keep the last curves: answering comes first."""

    def __init__(self, out, days, table):
        self.out, self.table, self.next = out, table, 0
        past, files = {}, sorted(f for f in glob.glob(os.path.join(days, "20*.json")) if os.path.basename(f)[:10] < str(table.day))[-28:]
        self.used = []
        for f in files:
            with open(f) as g:
                d = json.load(g)
            if d.get("v") == 2:
                errors.add(past, errors.load(d["err"]))
                self.used.append(d)
        self.learner = errors.Learner(table, past, len(self.used))
        try:
            with open(os.path.join(out, "today.json")) as g:
                self.learner.restore(json.load(g), time.time())
        except (OSError, ValueError, KeyError):
            pass  # a first start

    def see(self, snap, now):
        try:
            self.learner.add(snap)
            if now < self.next:
                return
            self.next = now + 600
            leads, today = self.learner.leads()
            if leads and "timetable" in leads:
                since = min([d["from"] for d in self.used] or [self.learner.start])
                write(self.out, "model.json", {"grid": errors.GRID, "made": int(now), "from": since, "days": len(self.used), "today": today,
                                               "hours": round(sum(d["to"] - d["from"] for d in self.used) / 3600, 1), "leads": leads})
                log(event="learned", today=today, curves=len(leads))
            write(self.out, "today.json", self.learner.save())
        except Exception as e:
            self.next = now + 600
            log(event="learning failed", why=f"{type(e).__name__}: {e}"[:160])


def write(folder, name, x):
    tmp = os.path.join(folder, f".{name}")
    with open(tmp, "w") as f:
        json.dump(x, f, separators=(",", ":"))
    os.replace(tmp, os.path.join(folder, name))


def main():
    a = argparse.ArgumentParser()
    for n in ("gtfs", "out", "record", "replay", "days"):
        a.add_argument("--" + n)
    a.add_argument("--speed", type=float, default=1)
    a.add_argument("--shift", action="store_true", help="replay as if it were happening now")
    a.add_argument("--loop", action="store_true")
    a = a.parse_args()
    timetable.check_clock_rules()
    files = sorted(glob.glob(os.path.join(a.replay, "tu_*.pb"))) if a.replay else None
    at = lambda f: int(os.path.basename(f)[3:-3])
    today = lambda t: dt.datetime.fromtimestamp(t, ZoneInfo(timetable.TZ)).date()
    now = at(files[0]) if files else time.time()
    t0 = time.time()
    if a.out:
        os.makedirs(a.out, exist_ok=True)
    if not files and not os.path.exists(a.gtfs):  # a new install starts itself
        os.makedirs(os.path.dirname(a.gtfs), exist_ok=True)
        log(event="first timetable", replaced=newer_timetable(a.gtfs, Source(TIMETABLE, 120)))
    table = timetable.Timetable(a.gtfs, today(now))
    log(event="timetable", day=str(table.day), events=len(table.events), seconds=round(time.time() - t0, 1))
    gate, src = feed.Gate(), Source(TRIPS)
    move = int(time.time() - at(files[0])) if files and a.shift else 0
    if a.out:
        log(event="network", stops_lines=network.build(a.gtfs, a.out, table.day, table, move))
    table.events = [(t + move, *rest) for t, *rest in table.events] if move else table.events
    mind = Mind(a.out, a.days, table) if a.out and a.days else None

    def step(raw, now):
        t = time.perf_counter()
        why = None
        if raw is not None:
            try:
                snap = feed.decode(raw)
                if move:
                    snap = feed.Snapshot(snap.as_of + move, {k: (r, c, [(q, s, t and t + move, z) for q, s, t, z in v])
                                                             for k, (r, c, v) in snap.trips.items()})
                snap = feed.right_day(snap, table)
                why = gate.check(snap, now)
                if mind and why in (None, "not newer"):
                    mind.see(snap, now)
            except feed.BadFeed as e:
                why = f"unreadable: {e}"
        good = gate.last
        live = good is not None and now - good.as_of <= DEAD_AFTER
        ready = boards.build(good, table, int(now), live)
        share = boards.showing(ready, table, int(now))
        size = boards.publish(a.out, ready, good.as_of if live else 0, int(now), [t for t, v in good.trips.items() if v[1]] if live else (), showing=share)
        log(event="snapshot", ok=why is None, why=why, trips=good.size if good else 0, live=live, showing=share,
            age=int(now - good.as_of) if good else None, bytes=size, ms=round(1000 * (time.perf_counter() - t)))

    if files:
        while True:
            for i, f in enumerate(files):
                t = time.time()
                step(open(f, "rb").read(), at(f) + move)
                if i + 1 < len(files) and a.speed:
                    time.sleep(max(0, (at(files[i + 1]) - at(f)) / a.speed - (time.time() - t)))
            if not a.loop:
                return
            gate = feed.Gate()
    failures = 0
    published = 0.0
    extra = {"vp": Source(BUSES), "al": Source(ALERTS)}
    timetable_src = Source(TIMETABLE, 60)
    while True:
        t = time.time()
        raw = None
        try:
            raw = src.get()
            failures = 0
        except Exception as e:  # the city being down must never stop us answering
            failures += 1
            log(event="fetch failed", why=str(e)[:120], failures=failures)
        if a.record:
            try:
                if raw is not None:
                    keep(a.record, "tu", t, raw)
                for name, x in extra.items():
                    more = x.get()
                    if more is not None:
                        keep(a.record, name, t, more)
            except Exception as e:  # recording is second to answering
                log(event="record failed", why=str(e)[:120])
        if today(t) != table.day:
            try:
                log(event="timetable check", replaced=newer_timetable(a.gtfs, timetable_src))
            except Exception as e:
                log(event="timetable check failed", why=str(e)[:120])
            table = timetable.Timetable(a.gtfs, today(t))
            log(event="timetable", day=str(table.day), events=len(table.events))
            if a.out:
                log(event="network", stops_lines=network.build(a.gtfs, a.out, table.day, table))
            mind = Mind(a.out, a.days, table) if mind else None
        if a.out and (raw is not None or t - published > 30):
            step(raw, t)
            published = t
        time.sleep(max(1, 10 - (time.time() - t)) * min(6, 1 + failures))


if __name__ == "__main__":
    main()
