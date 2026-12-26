"""Only records. Saves what the city says each time it changes, so a promise can be checked later against what the buses did.

  python record.py --out DIR --until UNIX_TIME      record until then
  python record.py --check DAY_FOLDER               minutes missing between 6 am and 10 pm

It needs nothing but the feed: a missing or broken timetable must never cost us a day.
"""
import argparse
import datetime as dt
import os
import re
import sys
import time

import run
import timetable
from errors import GAP


def missing(times, start, end):
    """Minutes between start and end that nobody recorded. Under 4 minutes between files is normal."""
    t = [start, *sorted(x for x in times if start < x < end), end]
    return round(sum(b - a for a, b in zip(t, t[1:]) if b - a > GAP) / 60)


def saved(folder):
    return [int(m[1]) for f in os.listdir(folder) if (m := re.match(r"tu_(\d+)\.pb", f))]


def check(folder):
    day = dt.date.fromisoformat(os.path.basename(folder.rstrip("/")))
    at = lambda hour: dt.datetime(day.year, day.month, day.day, hour, tzinfo=timetable.ZoneInfo(timetable.TZ)).timestamp()
    return missing(saved(folder), at(6), at(22))


def record(out, until, wait=10):
    feeds = {"tu": run.Source(run.TRIPS), "vp": run.Source(run.BUSES), "al": run.Source(run.ALERTS)}
    printed, start, files = run.Source(run.TIMETABLE, 120), time.time(), 0
    while (t := time.time()) < until:
        for name, src in feeds.items():
            try:
                raw = src.get()
                if raw is not None:
                    run.keep(out, name, t, raw)
                    files += name == "tu"
            except Exception as e:  # the city has bad minutes: say so and try again
                run.log(event="fetch failed", feed=name, why=str(e)[:120])
        if printed:
            try:
                with open(os.path.join(out, "timetable.zip"), "wb") as f:
                    f.write(printed.get())
                printed = None
            except Exception as e:
                run.log(event="timetable failed", why=str(e)[:120])
        time.sleep(max(1, min(wait, until - time.time()) - (time.time() - t)))
    times = [x for d in os.listdir(out) if os.path.isdir(os.path.join(out, d)) for x in saved(os.path.join(out, d))]
    lost = missing(times, start, until)
    run.log(event="done", files=files, minutes=round((until - start) / 60), missing=lost)
    return files, lost


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("--out")
    a.add_argument("--until", type=float)
    a.add_argument("--check")
    a = a.parse_args()
    timetable.check_clock_rules()
    if a.check:
        print(check(a.check))
    else:
        os.makedirs(a.out, exist_ok=True)
        files, lost = record(a.out, a.until)
        sys.exit(3 if not files or lost > 15 else 0)  # a red run makes GitHub send an email
