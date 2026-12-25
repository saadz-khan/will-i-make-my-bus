import collections, json, re, sys
d = sys.argv[1]; p = [json.loads(l) for l in open(d + "/phone.jsonl")]
kind = collections.Counter("no answer" if not x["big"] else "timetable" if "live data is down" in x["age"] else "says offline" if "offline" in x["age"] else "says the data is old" if "old, so" in x["age"] else "live" for x in p)
ages = sorted(int(m[1]) for x in p if (m := re.search(r"from (\d+) seconds", x["age"])))
print(f"\none browser left open {(p[-1]['t']-p[0]['t'])/60:.0f} minutes, looked at {len(p)} times: {dict(kind)}; data age middle {ages[len(ages)//2]} s, worst {ages[-1]} s; page errors {p[-1]['errors']}; memory {p[5]['mb']} MB at first, {p[-1]['mb']} MB at the end")
mem = collections.defaultdict(list)
for l in open(d + "/memory"):
    t, n, m = l.split()[:3]; v = float(re.match(r"[\d.]+", m)[0]) * {"KiB": 1 / 1024, "MiB": 1, "GiB": 1024}.get(m.lstrip("0123456789."), 0); mem[n.removeprefix("wimilab-").removesuffix("-1")].append(v)
print("memory in MB, first 5 minutes against last 5 minutes:", ", ".join(f"{n} {sum(v[:5])/len(v[:5]):.0f} -> {sum(v[-5:])/len(v[-5:]):.0f}" for n, v in sorted(mem.items()) if re.search("api|collector|db|planner|sender|front", n)))
rows = [json.loads(l) for l in open(d + "/riders.jsonl")]; s = [x for x in rows if x["saved"] or x["refused"]]; no = sum(1 for x in s if x["refused"] and not x["saved"]); print(f"seconds in which no warning could be saved: {no} of {len(s)} ({100*no/len(s):.2f}%)")
