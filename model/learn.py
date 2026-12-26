"""Compare every prediction with what the bus then did, and learn how wrong predictions usually are.

  python learn.py --gtfs FILE.zip --out DIR DAY_FOLDER [DAY_FOLDER ...]

The rules for what counts are in ingest/errors.py.
"""
import argparse
import collections
import datetime as dt
import glob
import gzip
import json
import os
import re
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "ingest"))
import feed
import timetable

from errors import GAP, GRID, TRAINS, Learner, Watcher, add, curve, fit, kind, load, note  # noqa: E402,F401


def read(f):
    b = gzip.open(f).read() if f.endswith(".gz") else open(f, "rb").read()
    return feed.decode(b)


def watch(folder, gtfs, past=None, days=0, every=600, views=None):
    """Play one recorded day forwards. -> the watcher, its timetable, and the curves riders would have had at each moment."""
    files = sorted(glob.glob(os.path.join(folder, "tu_*.pb*")), key=lambda f: int(re.search(r"tu_(\d+)", f).group(1)))
    if not files:
        return None
    first = int(re.search(r"tu_(\d+)", files[0]).group(1))
    table = timetable.Timetable(gtfs, dt.datetime.fromtimestamp(first, timetable.ZoneInfo(timetable.TZ)).date())
    w, bad, done, models, due = Learner(table, past, days), 0, [], [], 0
    w.gaps = []  # times we recorded nothing: what buses did then is unknown, not "missed"
    for f in files:
        try:
            s = feed.right_day(read(f), table)
            if w.last and s.as_of - w.last > GAP:
                w.gaps.append([w.last, s.as_of])
            w.add(s)
        except (feed.BadFeed, EOFError, OSError):
            bad += 1
            continue
        if w.last >= due:
            due = w.last + every
            done += w.done
            leads, today = w.leads()
            if leads:
                models.append([w.last, leads, today])
                if views is not None:  # everything the city was predicting at this moment, for judging trips with a change
                    views.append([w.last, {tid: [[seq, stop, t, kind(table, tid, seq, stop, t, w.last)] for seq, stop, t, skipped in stops if t and not skipped and w.last - 60 < t < w.last + 5400]
                                           for tid, (_, cancelled, stops) in s.trips.items() if not cancelled}])
    done += w.done
    w.leads()
    return w, table, done, models, len(files), bad


def study(w, table, done, files, bad):
    """Everything one day taught us, small enough to keep for ever."""
    if not w.last or w.last - w.start < 1800:
        return None
    err, seen = {k: v for k, v in w.today.items()}, {x[0] for x in done}
    train = lambda tid: table.trips.get(tid, ("",))[0] in TRAINS
    # A few trains never appear in the feed, and trains have no GPS, so we cannot tell whether they ran: both share one figure.
    planned = {tid for _, _, tid, _ in table.window(w.start + 600, w.last - 600)}
    never = len(planned - seen) / max(1, len(planned))
    for name, want in (("timetable", False), ("timetable-train", True)):
        late = collections.Counter()
        for tid, seq, stop, actual, _, _ in done:
            due = table.due(tid, seq, stop, actual) if actual and train(tid) == want else None
            if due and abs(actual - due) < 5400:
                late[actual - due] += 1
        err[name] = [late, round(sum(late.values()) * never)]
    return {"v": 2, "from": w.start, "to": w.last, "files": files, "bad": bad, "err": {k: [dict(c), g] for k, (c, g) in err.items()}}


def write(path, x):
    with open(path + ".new", "w") as f:
        json.dump(x, f, separators=(",", ":"))
    os.replace(path + ".new", path)


def meta(days):
    return {"grid": GRID, "made": max(d["to"] for d in days), "from": min(d["from"] for d in days), "days": len(days),
            "hours": round(sum(d["to"] - d["from"] for d in days) / 3600, 1), "files": sum(d["files"] for d in days), "bad": sum(d["bad"] for d in days)}


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--gtfs", required=True)
    a.add_argument("--out", required=True)
    a.add_argument("--samples", help="write held-out trips here, for testing the phone code")
    a.add_argument("--views", action="store_true", help="also keep every prediction every 10 minutes, for judging trips with a change")
    a.add_argument("--keep", type=int, default=28, help="learn from this many recent days")
    a.add_argument("--finished-only", action="store_true", help="skip today's folder: it is still being written")
    a.add_argument("folders", nargs="+")
    a = a.parse_args()
    timetable.check_clock_rules()
    os.makedirs(os.path.join(a.out, "days"), exist_ok=True)
    today = dt.datetime.now(timetable.ZoneInfo(timetable.TZ)).date().isoformat()
    folders = [f for f in sorted(a.folders) if not (a.finished_only and os.path.basename(f.rstrip("/")) >= today)][-a.keep:]
    days, past, newest, views = [], {}, None, [] if a.views else None
    for f in folders:
        saved = os.path.join(a.out, "days", os.path.basename(f.rstrip("/")) + ".json")
        x = json.load(open(saved)) if f != folders[-1] and os.path.exists(saved) else {}
        if x.get("v") != 2:
            r = watch(f, a.gtfs, past, len(days), views=views if f == folders[-1] else None)
            x = study(r[0], r[1], r[2], r[4], r[5]) if r else None
            if not x:
                continue
            write(saved, x)
            x = json.load(open(saved))
            newest = r
        else:
            newest = None
        days.append(x)
        before = add({}, past)
        add(past, load(x["err"]))
    if not days:
        raise SystemExit("Not enough recording to learn from yet. Keeping the old model.")
    model = {**meta(days), "leads": fit(past)}
    if "timetable" not in model["leads"] or len(model["leads"]) < 3:
        raise SystemExit("Too few arrivals to learn from. Keeping the old model.")
    write(os.path.join(a.out, "model.json"), model)
    print(json.dumps({"event": "learned", **{k: v for k, v in model.items() if k not in ("leads", "grid")}}))
    for k, v in sorted(model["leads"].items()):
        print(f"{k:>15} n={v['n']:6} gone={100 * v['gone']:.1f}%  5%={v['q'][3]:5}s  middle={v['q'][11]:4}s  95%={v['q'][19]:4}s")
    if a.samples and newest:  # what riders would have been told, judged by what the bus then did
        w, table, done, models, _, _ = newest
        printed = {k: v for k, v in fit(before if len(days) > 1 else past).items() if k.startswith("timetable")}
        trips = collections.defaultdict(dict)
        for tid, seq, stop, actual, preds, _ in done:
            trips[tid][seq] = (stop, actual, preds)
        write(a.samples, {"grid": GRID, "past": len(days) - 1, "views": views, "gaps": w.gaps, "end": w.last, "cut": models[0][0],
                          "models": [[t, {**printed, **m}, today] for t, m, today in models],
                          "routes": [table.trips.get(tid, ("?",))[0] for tid in trips],
                          "ids": list(trips), "trips": [[[q, s, act, pr] for q, (s, act, pr) in sorted(v.items())] for v in trips.values()]})


if __name__ == "__main__":
    main()
