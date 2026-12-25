"""What the phone needs to know about the city: stops, lines, and each day's timetable. Built once a day."""
import collections
import csv
import datetime as dt
import io
import json
import os
import zipfile
from zoneinfo import ZoneInfo

import boards
import timetable


def _write(path, data: bytes):
    tmp = f"{path}.{os.getpid()}"
    with open(tmp, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def lines(table):
    """Every distinct order of stops a route runs, as positions in the stop list."""
    trips = collections.defaultdict(list)
    for t, stop, tid, seq in table.events:
        trips[tid].append((seq, stop))
    found = {}
    for tid, s in trips.items():
        route, head = table.trips[tid]
        found.setdefault((route, tuple(x for _, x in sorted(set(s)))), head)
    return found


def build(gtfs, out, day, table=None, move=0):
    """Writes network.json, and the full timetable for today and tomorrow (so tonight you can plan the morning).

    Files are named by weekday, 0 to 6: seven fixed addresses, so there is no date to make up. The real date is inside.
    `move` shifts a recording to the present.
    """
    tz = ZoneInfo(timetable.TZ)
    days = [day, day + dt.timedelta(days=1)]
    tables = [table if table and table.day == day else timetable.Timetable(gtfs, day), timetable.Timetable(gtfs, days[1])]
    z = zipfile.ZipFile(gtfs)
    rows = list(csv.DictReader(io.TextIOWrapper(z.open("stops.txt"), encoding="utf-8-sig")))
    kinds = {r["route_short_name"]: int(r["route_type"]) for r in csv.DictReader(io.TextIOWrapper(z.open("routes.txt"), encoding="utf-8-sig"))}
    found = {}
    for t in tables:
        found |= lines(t)
    used = {s for _, stops in found for s in stops}
    rows = [r for r in rows if r["stop_id"] in used]
    at = {r["stop_id"]: i for i, r in enumerate(rows)}
    noon = dt.datetime(day.year, day.month, day.day, 12, tzinfo=tz)
    until = max(r["end_date"] for r in csv.DictReader(io.TextIOWrapper(z.open("calendar.txt"), encoding="utf-8-sig")))
    net = {"day": day.isoformat(), "until": f"{until[:4]}-{until[4:6]}-{until[6:]}", "days": [d.isoformat() for d in days], "offset": int(noon.utcoffset().total_seconds()),
           "stops": [[r["stop_id"], r["stop_name"].strip(), round(float(r["stop_lat"]), 5), round(float(r["stop_lon"]), 5)] for r in rows],
           "trains": sorted(k for k, v in kinds.items() if v in (0, 1, 2)),
           "lines": [[route, [at[s] for s in stops]] for (route, stops), _ in sorted(found.items())]}
    shown = [dt.datetime.fromtimestamp(noon.timestamp() + move + i * 86400, tz).date() for i in (0, 1)]
    net["days"] = [d.isoformat() for d in shown]
    _write(os.path.join(out, "network.json"), json.dumps(net, separators=(",", ":"), ensure_ascii=False).encode())
    for d, t, name in zip(days, tables, shown):
        start = int(dt.datetime(d.year, d.month, d.day, tzinfo=tz).timestamp())
        groups = [collections.defaultdict(list) for _ in range(boards.GROUPS)]
        for when, stop, tid, seq in t.window(start, start + 30 * 3600):
            route, head = t.trips[tid]
            groups[boards.group_of(stop)][stop].append([when + move, route, head, tid, seq])
        boards.publish(out, {str(i): json.dumps({"group": i, "day": name.isoformat(), "stops": g}, separators=(",", ":"), ensure_ascii=False).encode()
                             for i, g in enumerate(groups)}, start, start, name=f"day-{name.weekday()}.bin")
    return len(net["stops"]), len(net["lines"])
