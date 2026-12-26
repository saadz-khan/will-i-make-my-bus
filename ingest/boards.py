"""Turn one good snapshot into one file holding ready answers for every stop, in 512 fixed groups.

Why groups: with one address per stop, made-up stop numbers slip past the cache and reach us. With 512
addresses there is nothing to make up, the API gets 12 times fewer requests, and we never learn which stop a
rider looked at.

File layout: one line of JSON (header with an index), then the answers back to back.
The API only looks up a slice of bytes, so answering costs the same for 1 rider or 1,000,000.
"""
import collections
import hashlib
import json
import os

import errors

AHEAD, BEHIND, MOST = 90 * 60, 60, 30
GROUPS = 512


def group_of(stop):
    """The phone does the same sum: FNV-1a, 32 bit."""
    h = 2166136261
    for c in stop.encode():
        h = (h ^ c) * 16777619 & 0xFFFFFFFF
    return h % GROUPS


def build(snap, table, now, live_ok=True):
    """-> {group: bytes}. Live times win and say what kind they are (errors.py); the timetable fills the gaps as kind 0."""
    by_stop = collections.defaultdict(list)
    seen = set()
    if snap is not None and live_ok:
        for tid, (_, cancelled, stops) in snap.trips.items():
            route, head = table.trips.get(tid, ("?", ""))
            if cancelled:
                seen.add(tid)
                continue
            if stops:
                seen.add(tid)
            for seq, stop, t, skipped in stops:
                if t and not skipped and now - BEHIND <= t <= now + AHEAD:
                    by_stop[stop].append((t, route, head, tid, seq, errors.kind(table, tid, seq, stop, t, snap.as_of)))
    for t, stop, tid, seq in table.window(now - BEHIND, now + AHEAD):
        if tid not in seen:
            route, head = table.trips[tid]
            by_stop[stop].append((t, route, head, tid, seq, 0))
    as_of = snap.as_of if snap is not None and live_ok else 0
    groups = [{} for _ in range(GROUPS)]
    for stop in table.stops:
        groups[group_of(stop)][stop] = [
            {"t": t, "route": r, "to": h, "trip": tid, "seq": q, "live": l}
            for t, r, h, tid, q, l in sorted(by_stop.get(stop, ()))[:MOST]]
    return {str(i): json.dumps({"group": i, "at": now, "asOf": as_of, "stops": g}, separators=(",", ":"), ensure_ascii=False).encode()
            for i, g in enumerate(groups)}


def showing(boards, table, now):
    """Of the arrivals the timetable expects in the next 90 minutes, the share riders can see. About 1 when all is well."""
    planned = len(table.window(now - BEHIND, now + AHEAD))
    return round(sum(b.count(b'"t":') for b in boards.values()) / planned, 3) if planned >= 500 else None  # too few at night to judge


def publish(directory, boards, as_of, built_at, cancelled=(), name="boards.bin", showing=None):
    """All or nothing: write aside, flush to disk, then rename. Readers never see half a file."""
    index, off, body = {}, 0, []
    for key, b in boards.items():
        index[key] = [off, len(b)]
        off += len(b)
        body.append(b)
    blob = b"".join(body)
    head = json.dumps({"v": 1, "asOf": as_of, "builtAt": built_at, "bytes": off, "cancelled": sorted(cancelled), "showing": showing,
                       "sha256": hashlib.sha256(blob).hexdigest(), "index": index}, separators=(",", ":")).encode()
    tmp = os.path.join(directory, f".{name}.{os.getpid()}")
    with open(tmp, "wb") as f:
        f.write(head + b"\n" + blob)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, os.path.join(directory, name))
    return len(head) + 1 + off
