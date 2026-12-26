// Several recorded days together: did the promise hold on ordinary days, on each of them and at rush hour?   usage: pool.ts DAY=samples.json ...
import { latest, latestChange } from "../shared/plan.ts";
import { onTime, rides, TRAIN, twoBuses } from "./judge.ts";
type Row = { day: string; at: number; ok: boolean; city: boolean; four: boolean }; // at: Calgary hour the bus was due
const hour = (t: number) => (((t - 21600) % 86400) / 3600), pct = (r: boolean[]) => r.length ? (100 * r.filter(Boolean).length / r.length).toFixed(1) + "%" : "-";
const buses: Row[] = [], trains: Row[] = [], changes: Row[] = [], unsure = new Map<string, number>(), days: string[] = [];
for (const arg of process.argv.slice(2)) {
  const [day, file] = arg.split("="); days.push(day); let no = 0, n = 0;
  for (const c of rides(file).cases) {
    const at = latest(c.m, c.leg, c.by, 0.95), bus = c.leg.on !== TRAIN; if (bus) n++;
    if (at === null) { if (bus) no++; continue; }
    (bus ? buses : trains).push({ day, at: hour(c.leg.bus), ok: onTime(c, at), city: onTime(c, c.leg.bus), four: onTime(c, c.leg.bus - 240) });
  }
  unsure.set(day, no / n);
  for (const c of twoBuses(file)) {
    const at = latestChange(c.m, c.first, c.next, 0, c.by, 0.95); if (at === null) continue;
    const made = (t: number) => { const e = c.end(t); return c.a !== null && c.a >= t && e !== null && e <= c.by; };
    changes.push({ day, at: hour(c.first.bus), ok: made(at), city: made(c.first.bus), four: made(c.first.bus - 240) });
  }
}
/** Range that covers 95% of re-draws of whole days: buses on one day share its weather and traffic, so they are not separate evidence. */
function range(rows: Row[]) {
  if (days.length < 3) return "needs 3 days"; let seed = 11; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const g = days.map(d => { const r = rows.filter(x => x.day === d); return [r.filter(x => x.ok).length, r.length]; }), out: number[] = [];
  for (let k = 0; k < 2000; k++) { let o = 0, n = 0; for (const _ of g) { const x = g[Math.floor(rnd() * g.length)]; o += x[0]; n += x[1]; } if (n) out.push(o / n); }
  out.sort((a, b) => a - b); return `${(100 * out[Math.floor(out.length * 0.025)]).toFixed(1)}-${(100 * out[Math.floor(out.length * 0.975)]).toFixed(1)}`;
}
const line = (what: string, r: Row[]) => ({ what, rides: r.length, onTime: pct(r.map(x => x.ok)), likelyRange: range(r), trustingTheCity: pct(r.map(x => x.city)), always4MinEarly: pct(r.map(x => x.four)) });
const between = (a: number, b: number) => buses.filter(x => x.at >= a && x.at < b);
console.log(`${days.length} day(s): ${days.join(", ")}\nWhen we said "95% sure"`);
console.table([line("BUSES, the claim", buses), line("morning rush, 6:30-9:00", between(6.5, 9)), line("evening rush, 3:30-6:30", between(15.5, 18.5)), line("one change of bus", changes), line("trains", trains)]);
console.log("Buses, each day"); console.table(days.map(d => { const r = buses.filter(x => x.day === d); return { day: d, rides: r.length, onTime: pct(r.map(x => x.ok)), trustingTheCity: pct(r.map(x => x.city)), always4MinEarly: pct(r.map(x => x.four)), notCertain: (100 * unsure.get(d)!).toFixed(1) + "%" }; }));
const good = buses.filter(x => x.ok).length / buses.length;
console.log(good >= 0.95 ? "The promise held: at least 95% of these bus rides were on time." : "THE PROMISE DID NOT HOLD: fewer than 95% of these bus rides were on time.");
