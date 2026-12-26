// Real rides from a recorded day, with the error curves riders had at that moment: never anything learned later.
import { readFileSync } from "node:fs";
import type { Leg, Model } from "../shared/plan.ts";
export type Case = { bus: number; lead: number; m: Model; leg: { bus: number; arrive: number; asOf: number; on: number; off: number }; by: number; a: number | null; b: number | null };
export const LEADS = [5, 10, 15, 20, 30], TRAIN = 1;
export function rides(file: string, seed = 5) {
  const s = JSON.parse(readFileSync(file, "utf8")), rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, cases: Case[] = [];
  const models: [number, Model][] = s.models.map(([t, leads]: any) => [t, { grid: s.grid, leads, hours: 0, days: s.past, from: 0 }]);
  const at = (t: number) => { let r: Model | null = null; for (const [n, m] of models) { if (n > t) break; r = m; } return r; };
  s.trips.forEach((stops: any[], k: number) => { for (const lead of LEADS) stops.forEach(([, , a, pa], i) => {
    const p = pa[lead], m = p && at(p[0]);
    if (!m?.leads.timetable) return;
    for (let j = i + 3; j < stops.length; j += 1 + Math.floor(rnd() * 12)) {
      const [, , b, pb] = stops[j], q = (Object.values(pb) as number[][]).find(x => Math.abs(x[0] - p[0]) <= 45), spare = rnd();
      if (q && q[1] <= s.end - 600) cases.push({ bus: k, lead, m, leg: { bus: p[1], arrive: q[1], asOf: p[0], on: p[2], off: q[2] }, by: q[1] + 60 + spare * 900, a, b });
    }
  }); });
  return { cases, past: s.past as number, from: s.cut as number, to: s.end as number, today: s.models.at(-1)?.[2], rnd };
}
/** Reached the stop at `at`: did they catch it and get there in time? */
export const onTime = (c: Case, at: number) => c.a !== null && c.b !== null && c.a >= at && c.b <= c.by;

export type ChangeCase = { bus: string; m: Model; first: Leg; next: Leg[]; by: number; a: number | null; end: (at: number) => number | null };
/** Two buses, one after the other, at the same stop: what we would have said, and when you would really have got there. */
export function twoBuses(file: string, after = 0, want = 6000, seed = 7): ChangeCase[] {
  const s = JSON.parse(readFileSync(file, "utf8")), rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, out: ChangeCase[] = [];
  const models: [number, Model][] = s.models.map(([t, leads]: any) => [t, { grid: s.grid, leads, hours: 0, days: s.past, from: 0 }]), modelAt = (t: number) => { let r: Model | null = null; for (const [n, m] of models) { if (n > t) break; r = m; } return r; };
  if (!s.views) return out;
  const route = new Map<string, string>(s.ids.map((id: string, i: number) => [id, s.routes[i]])), real = new Map<string, number | null>(); // trip/place in trip -> when it really came
  s.trips.forEach((st: any[], i: number) => st.forEach(([seq, , act]) => real.set(s.ids[i] + "/" + seq, act)));
  type Call = [number, string, number, number]; // place in trip, stop, predicted, situation
  const views = s.views.filter((v: any) => v[0] >= after && modelAt(v[0])?.leads.timetable).map(([t, trips]: any) => { const at = new Map<string, [string, number][]>(); for (const id in trips) trips[id].forEach((c: Call, i: number) => { const l = at.get(c[1]); l ? l.push([id, i]) : at.set(c[1], [[id, i]]); }); return { t, trips, ids: Object.keys(trips), at }; }).filter((v: any) => v.ids.length);
  const leg = (t: number, x: Call, y: Call): Leg => ({ bus: x[2], arrive: y[2], asOf: t, on: x[3], off: y[3] });
  for (let tries = 0; views.length && tries < want * 60 && out.length < want; tries++) {
    const v = views[Math.floor(rnd() * views.length)], k = v.ids[Math.floor(rnd() * v.ids.length)], st: Call[] = v.trips[k], i = Math.floor(rnd() * st.length), j = i + 3 + Math.floor(rnd() * 20);
    if (j >= st.length || st[i][2] < v.t + 180 || st[i][2] > v.t + 1800) continue;
    const here = v.at.get(st[j][1])!.filter(([id]: any) => route.get(id) !== route.get(k)), pick = here[Math.floor(rnd() * here.length)];
    if (!pick) continue;
    const R = route.get(pick[0]), j2 = pick[1] + 3 + Math.floor(rnd() * 20), off = v.trips[pick[0]][j2]?.[1];
    if (!off || !R) continue;
    const line = here.filter(([id]: any) => route.get(id) === R).map(([id, c]: any) => ({ id, c: v.trips[id][c] as Call, d: v.trips[id].slice(c + 1).find((x: Call) => x[1] === off) as Call })).filter((x: any) => x.d).sort((a: any, b: any) => a.c[2] - b.c[2]);
    const get = st[j][2] + 30, next = line.filter((n: any) => n.c[2] > get - 600).slice(0, 4), likely = next.find((n: any) => n.c[2] >= get);
    if (!likely || likely.c[2] > get + 1500 || likely.d[2] > s.end - 1500) continue;
    if ((s.gaps ?? []).some(([from, to]: any) => v.t < to && likely.d[2] + 1500 > from)) continue; // we were not recording: nobody knows how it went
    out.push({ bus: k + "/" + R, m: modelAt(v.t)!, first: leg(v.t, st[i], st[j]), next: next.map((n: any) => leg(v.t, n.c, n.d)), by: likely.d[2] + 60 + rnd() * 900, a: real.get(k + "/" + st[i][0]) ?? null,
      end: () => { const got = real.get(k + "/" + st[j][0]) ?? null; if (got === null) return null;
        const on = line.map((n: any) => ({ c: real.get(n.id + "/" + n.c[0]) ?? null, d: real.get(n.id + "/" + n.d[0]) ?? null })).filter((x: any) => x.c !== null && x.c >= got + 30).sort((a: any, b: any) => a.c - b.c)[0]; return on?.d ?? null; } });
  }
  return out;
}
