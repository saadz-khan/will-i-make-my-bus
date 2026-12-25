// Is this better than what riders do now? Same buses, same deadlines, different habits.   usage: compare.ts samples.json [only after this time]
import { chance, latest, latestChange } from "../shared/plan.ts";
import { LEADS, onTime, rides, TRAIN, twoBuses, type Case } from "./judge.ts";
const s = rides(process.argv[2]), after = Number(process.argv[3] ?? 0), rnd = s.rnd, cases = s.cases.filter(c => c.leg.asOf >= after);
/** Range that covers 95% of re-draws of whole buses: rides on one bus are not separate evidence. */
function range(rows: { bus: number; ok: boolean }[]) {
  const by = new Map<number, [number, number]>(); for (const r of rows) { const x = by.get(r.bus) ?? [0, 0]; x[0] += +r.ok; x[1]++; by.set(r.bus, x); }
  const g = [...by.values()], out: number[] = [];
  for (let t = 0; t < 400; t++) { let o = 0, n = 0; for (let i = 0; i < g.length; i++) { const x = g[Math.floor(rnd() * g.length)]; o += x[0]; n += x[1]; } out.push(o / n); }
  out.sort((a, b) => a - b); return `${(100 * out[10]).toFixed(1)}-${(100 * out[389]).toFixed(1)}`;
}
const pct = (x: number) => (100 * x).toFixed(1) + "%", share = (r: { ok: boolean }[]) => r.length ? pct(r.filter(x => x.ok).length / r.length) : "-";
const clock = (t: number) => new Date((t - 21600) * 1000).toISOString().slice(0, 16).replace("T", " ");
console.log(`${cases.length} rides on ${new Set(cases.map(c => c.bus)).size} buses and trains, ${clock(Math.max(after, s.from))} to ${clock(s.to)} Calgary time. ${s.past} earlier day(s) known. Today against them: ${JSON.stringify(s.today)}`);
function table(name: string, cases: Case[]) {
  const say = cases.map(c => ({ c, at: latest(c.m, c.leg, c.by, 0.95) })), yes = say.filter(x => x.at !== null), no = say.filter(x => x.at === null);
  if (!yes.length) return console.log(`\n${name}: we promised nothing (${no.length} rides)`);
  console.log(`\n${name}: we promised 95% on ${yes.length} rides and said "not certain" on ${no.length} (${pct(no.length / cases.length)})`);
  const habit = (n: string, at: (x: typeof yes[0]) => number) => { const r = yes.map(x => ({ bus: x.c.bus, ok: onTime(x.c, at(x)) })), w = yes.map(x => x.c.a === null ? -1 : x.c.a - at(x)).filter(x => x >= 0);
    return { habit: n, onTime: share(r), likelyRange: range(r), averageWaitMin: +(w.reduce((a, b) => a + b, 0) / w.length / 60).toFixed(1) }; };
  console.table([habit("exactly when the city says", x => x.c.leg.bus), ...[2, 3, 4, 5, 10].map(n => habit(`always ${n} minutes early`, x => x.c.leg.bus - 60 * n)), habit("Will I Make It, 95%", x => x.at!)]);
  if (no.length) console.log(`"Not certain" rides: being 5 minutes early worked for ${share(no.map(x => ({ ok: onTime(x.c, x.c.leg.bus - 300) })))} of them.`);
  return yes;
}
const isBus = (c: Case) => c.leg.on !== TRAIN, yes = table("Buses", cases.filter(isBus)) ?? []; table("Trains", cases.filter(c => !isBus(c)));
console.log("\nBuses by how far ahead"); console.table(LEADS.map(l => { const r = yes.filter(x => x.c.lead === l).map(x => ({ bus: x.c.bus, ok: onTime(x.c, x.at!) })); return { minutesAhead: l, onTime: share(r), likelyRange: r.length ? range(r) : "", rides: r.length, buses: new Set(r.map(x => x.bus)).size }; }));
console.log("\nBuses by situation"); console.table([["not started", 2], ["on time", 3], ["late", 4], ["ahead", 5], ["not in timetable", 6]].map(([situation, k]) => { const r = yes.filter(x => x.c.leg.on === k).map(x => ({ bus: x.c.bus, ok: onTime(x.c, x.at!) })); return { situation, onTime: share(r), rides: r.length, minutesEarly: r.length ? +(yes.filter(x => x.c.leg.on === k).reduce((t, x) => t + x.c.leg.bus - x.at!, 0) / r.length / 60).toFixed(1) : null }; }));
console.log("\nWhen we give any chance, is it true? (you reach the stop at a random moment)");
const bins = new Map<number, { bus: number; ok: boolean; p: number }[]>();
for (const c of cases) for (let i = 0; i < 2; i++) { const at = c.leg.bus - 420 + rnd() * 600, p = chance(c.m, c.leg, at, c.by), b = Math.min(9, Math.floor(p * 10)); bins.set(b, [...bins.get(b) ?? [], { bus: c.bus, ok: onTime(c, at), p }]); }
console.table([...bins].sort((a, b) => a[0] - b[0]).map(([, r]) => ({ weSaid: pct(r.reduce((t, x) => t + x.p, 0) / r.length), happened: share(r), likelyRange: range(r), rides: r.length })));

{ const cs = twoBuses(process.argv[2], after), say = cs.map(c => ({ c, at: latestChange(c.m, c.first, c.next, 0, c.by, 0.95) })), yes = say.filter(x => x.at !== null), ok = (c: typeof cs[0], at: number) => { const e = c.end(at); return c.a !== null && c.a >= at && e !== null && e <= c.by; };
  console.log(`\nTrips with one change of bus: ${cs.length}. We promised 95% on ${yes.length} and said "not certain" on ${cs.length - yes.length}.`);
  if (yes.length) console.table([["exactly when the city says", (x: typeof yes[0]) => x.c.first.bus], ["always 5 minutes early", (x: typeof yes[0]) => x.c.first.bus - 300], ["Will I Make It, 95%", (x: typeof yes[0]) => x.at!]].map(([habit, at]: any) => { const r = yes.map(x => ({ bus: x.c.bus as any, ok: ok(x.c, at(x)) })); return { habit, onTime: share(r), likelyRange: range(r) }; }));
  const eighty = cs.map(c => ({ c, at: latestChange(c.m, c.first, c.next, 0, c.by, 0.8) })).filter(x => x.at !== null).map(x => ({ bus: x.c.bus as any, ok: ok(x.c, x.at!) })); if (eighty.length) console.log(`80% promise: ${share(eighty)} (${range(eighty)}) on ${eighty.length} trips`);
  const no = say.filter(x => x.at === null); if (no.length) console.log(`"Not certain" trips: being 5 minutes early worked for ${share(no.map(x => ({ ok: ok(x.c, x.c.first.bus - 300) })))} of them.`); }
