// Plays a recorded day through the phone's own code: did the promise hold? usage: check.ts samples.json [score folder]
// Each day keeps its own result; the public score adds up the last 28.
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { latest } from "../shared/plan.ts";
import { LEADS, onTime, rides } from "./judge.ts";
const s = rides(process.argv[2]), rows: any[] = [];
for (const want of [0.95, 0.8]) for (const lead of LEADS) {
  let n = 0, ok = 0, none = 0; const buses = new Set<number>();
  for (const c of s.cases) if (c.lead === lead) {
    const at = latest(c.m, c.leg, c.by, want);
    if (at === null) { none++; continue; }
    n++; buses.add(c.bus); ok += +onTime(c, at);
  }
  rows.push({ promised: want, minutesAhead: lead, delivered: n ? +(ok / n).toFixed(3) : null, kept: ok, checked: n, buses: buses.size, refused: none });
}
console.table(rows);
if (process.argv[3]) {
  const dir = process.argv[3], save = (f: string, x: unknown) => { writeFileSync(f + ".new", JSON.stringify(x)); renameSync(f + ".new", f); };
  mkdirSync(dir + "/scores", { recursive: true });
  save(`${dir}/scores/${Math.floor(s.from)}.json`, { v: 2, from: Math.floor(s.from), to: s.to, rows });
  const all = readdirSync(dir + "/scores").filter(f => f.endsWith(".json")).sort().map(f => JSON.parse(readFileSync(`${dir}/scores/${f}`, "utf8"))).filter(d => d.v === 2).slice(-28);
  save(dir + "/score.json", { from: all[0].from, to: all.at(-1).to, days: all.length, rows: rows.map((r, i) => {
    const sum = (k: string) => all.reduce((t, d) => t + d.rows[i][k], 0), checked = sum("checked");
    return { promised: r.promised, minutesAhead: r.minutesAhead, delivered: checked ? +(sum("kept") / checked).toFixed(3) : null, checked, buses: sum("buses"), refused: sum("refused") };
  }) });
}
