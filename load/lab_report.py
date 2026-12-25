import json, sys
d = sys.argv[1]; rows = [json.loads(l) for l in open(d + "/riders.jsonl")]
marks = [(int(l.split(" ", 1)[0]), l.split(" ", 1)[1].strip()) for l in open(d + "/marks")]
print(f"{'what happened':66} {'answers':>8} {'failed':>7} {'p99 ms':>7} {'oldest':>7} {'saved':>6} {'refused':>7} {'no saving for':>13}")
for (a, name), (b, _) in zip(marks, marks[1:]):
    r = [x for x in rows if a <= x["t"] < b]
    if not r: continue
    ok, bad = sum(x["ok"] for x in r), sum(x["bad"] for x in r); why = {}
    for x in r:
        for k, n in x["why"].items(): why[k] = why.get(k, 0) + n
    gap = [x["t"] for x in r if x["refused"] and not x["saved"]]
    print(f"{name:66} {ok+bad:8} {bad:7} {sorted(x['p99'] for x in r)[-1]:7} {max(x['old'] for x in r):6}s {sum(x['saved'] for x in r):6} {sum(x['refused'] for x in r):7} {len(gap):11} s  {why or ''}")
t = sum(x["ok"] + x["bad"] for x in rows); f = sum(x["bad"] for x in rows); print(f"all: {t} answers, {f} failed ({100*f/t:.4f}%)")
