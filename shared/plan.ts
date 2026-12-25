// The whole trip calculation. Runs on the phone, so your address and plans never leave it.
export type Curve = { gone: number; n: number; q: number[] };
export type Model = { grid: number[]; leads: Record<string, Curve>; hours: number; days: number; from: number; today?: { n: number; early: number; late: number } };
export type Network = { day: string; days: string[]; offset: number; stops: [string, string, number, number][]; trains: string[]; lines: [string, number[]][] };
export type Arrival = { t: number; route: string; to: string; trip: string; seq: number; live: number }; // 0 = printed timetable, 1-6 = live, by situation (ingest/errors.py);
export type Boards = Map<string, { asOf: number; arrivals: Arrival[] }>; // by stop id
export type Walk = Map<number, number>; // stop position -> seconds on foot
export type Pair = { route: string; from: number; to: number; walk: number };
export type Change = { first: Pair; second: Pair; walk: number }; // walk: seconds between the two stops
export type Second = { route: string; to: string; bus: number; arrive: number; board: string; off: string; walk: number; live: boolean; off_at: number }; // off_at: when the first bus gets to the change
export type Ride = {
  trip: string; route: string; to: string; from: string; dest: string; live: boolean; on: number; off: number;
  bus: number; arrive: number; asOf: number;   // when the bus should come, when it should get you there, how old the news is
  leaveBy: number | null;                      // latest time to leave and still keep the promise
  chanceNow: number; chance: (leaveAt: number) => number;
  sureBy: number;                              // time you can promise someone, if you leave now...
  sureLeave: number;                           // ...or as late as this
  bestLeave: number;                           // latest time to leave without losing any real chance
  then?: Second;                               // the second bus, if you change
};

export const GROUPS = 512;
export function groupOf(stop: string) {
  let h = 2166136261;
  for (let i = 0; i < stop.length; i++) h = Math.imul(h ^ stop.charCodeAt(i), 16777619) >>> 0;
  return h % GROUPS;
}

/** Share of buses that come earlier than `x` seconds after the time we were told. */
export function below(c: Curve, grid: number[], x: number) {
  const q = c.q;
  if (x <= q[0]) return 0;
  if (x > q[q.length - 1]) return 1;
  let i = 1;
  while (q[i] < x) i++;
  const span = q[i] - q[i - 1];
  return (grid[i - 1] + (span ? (x - q[i - 1]) / span : 1) * (grid[i] - grid[i - 1])) / 100;
}

const TRAIN_TIMETABLE = -1, leadsOf = new WeakMap<Model, number[]>();
/** The two nearest measured cases and how much each counts. `lead` = how far ahead the prediction was made. */
function curves(m: Model, lead: number, kind: number): [Curve, number][] {
  if (kind <= 0) return [[(kind === TRAIN_TIMETABLE && m.leads["timetable-train"]) || m.leads.timetable, 1]];
  let ks = leadsOf.get(m);
  if (!ks) leadsOf.set(m, ks = Object.keys(m.leads).filter(k => /^\d+$/.test(k)).map(Number).sort((a, b) => a - b));
  const min = lead / 60, of = (k: number) => m.leads[`${kind}/${k}`] ?? m.leads[k];
  if (!ks.length) return [[m.leads.timetable, 1]];
  if (min <= ks[0]) return [[of(ks[0]), 1]];
  for (let i = 1; i < ks.length; i++) if (min <= ks[i]) {
    const w = (min - ks[i - 1]) / (ks[i] - ks[i - 1]);
    return [[of(ks[i - 1]), 1 - w], [of(ks[i]), w]];
  }
  return [[of(ks[ks.length - 1]), 1]];
}
export const early = (m: Model, lead: number, kind: number, x: number) => curves(m, lead, kind).reduce((s, [c, w]) => s + w * below(c, m.grid, x), 0);
const gone = (m: Model, lead: number, kind: number) => curves(m, lead, kind).reduce((s, [c, w]) => s + w * c.gone, 0);

export type Leg = { bus: number; arrive: number; asOf: number; on: number; off: number }; // on, off: the situation at each stop
/** Chance of catching this bus when you reach the stop at `at`, AND being there by `by`. Rounds against us, never for us. */
export function chance(m: Model, r: Leg, at: number, by: number) {
  const missed = early(m, r.bus - r.asOf, r.on, at - r.bus), late = 1 - early(m, r.arrive - r.asOf, r.off, by - r.arrive);
  return Math.max(0, 1 - missed - late) * (1 - gone(m, r.arrive - r.asOf, r.off));
}
/** Latest moment to be at the stop that still gives the wanted chance, or null if no moment does. */
export const latest = (m: Model, r: Leg, by: number, want: number) => last(at => chance(m, r, at, by), r.bus, want);
function last(f: (at: number) => number, bus: number, want: number): number | null {
  let lo = bus - 3600, hi = bus + 1800;
  if (f(lo) < want) return null;
  for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (f(mid) >= want) lo = mid; else hi = mid; }
  return Math.floor(lo);
}

// ---- one change. The first bus can get in at any of 40 equally likely times. For each, you take the next bus you can still catch.
const STEPS = 40, SLACK = 30; // seconds to get off, look round and get on
const spread = (m: Model, r: Leg): number[] => { // when the first bus really gets in
  const cs = curves(m, r.arrive - r.asOf, r.off), out: number[] = [];
  for (let i = 0; i < STEPS; i++) { const p = (i + 0.5) * 100 / STEPS; let k = 1; while (m.grid[k] < p) k++;
    out.push(r.arrive + cs.reduce((s, [c, w]) => s + w * (c.q[k - 1] + (p - m.grid[k - 1]) / (m.grid[k] - m.grid[k - 1]) * (c.q[k] - c.q[k - 1])), 0)); }
  return out;
};
/** Chance that the rest of the trip works out, given you were on the first bus. `next`: the second line's buses, soonest first. */
export function onward(m: Model, first: Leg, next: Leg[], walk: number, by: number): number {
  let sum = 0;
  for (const off of spread(m, first)) { let still = 1; const at = off + walk + SLACK;
    for (const n of next) { const miss = early(m, n.bus - n.asOf, n.on, at - n.bus); sum += still * chance(m, n, at, by); still *= miss; if (still < 0.005) break; } }
  return sum / STEPS * (1 - gone(m, first.arrive - first.asOf, first.off));
}
/** Being too late for the first bus and a bad change are counted as separate bad luck: rounds against us. */
const both = (m: Model, first: Leg, rest: number, at: number) => Math.max(0, rest - early(m, first.bus - first.asOf, first.on, at - first.bus));
export const latestChange = (m: Model, first: Leg, next: Leg[], walk: number, by: number, want: number) => { const rest = onward(m, first, next, walk, by); return last(at => both(m, first, rest, at), first.bus, want); };

/** Time on foot: straight line plus a third for corners, at an easy 1.2 m a second. */
export function footSeconds(aLat: number, aLon: number, bLat: number, bLon: number) {
  const y = (aLat - bLat) * 111200, x = (aLon - bLon) * 111200 * Math.cos(aLat * Math.PI / 180);
  return Math.hypot(x, y) * 1.33 / 1.2;
}
export function near(net: Network, lat: number, lon: number, maxSeconds: number, most = 12): Walk {
  return new Map(net.stops.map((s, i) => [i, footSeconds(lat, lon, s[2], s[3])] as [number, number]).filter(x => x[1] <= maxSeconds).sort((a, b) => a[1] - b[1]).slice(0, most));
}

/** Direct lines between the two places: for each route the pair of stops with the least walking. */
export function pairs(net: Network, from: Walk, to: Walk, most = 4): Pair[] {
  const best = new Map<string, Pair>();
  for (const [route, stops] of net.lines) {
    let board = -1, boardWalk = Infinity, found: Pair | null = null;
    for (const s of stops) { // best place to get on so far, then every place to get off
      const off = to.get(s);
      if (off !== undefined && board >= 0 && board !== s && (!found || boardWalk + off < found.walk)) found = { route, from: board, to: s, walk: boardWalk + off };
      const on = from.get(s);
      if (on !== undefined && on < boardWalk) { board = s; boardWalk = on; }
    }
    if (found) { const k = `${route}/${found.from}/${found.to}`, old = best.get(k); if (!old || found.walk < old.walk) best.set(k, found); }
  }
  const all = [...best.values()].sort((a, b) => a.walk - b.walk), seen = new Map<string, number>();
  return all.filter(p => { const n = seen.get(p.route) ?? 0; seen.set(p.route, n + 1); return n < 2; }).slice(0, most); // two directions of a loop at most
}

/** Trips with one change: for each pair of lines, the best place to change, judged by rough travel time. */
export function changes(net: Network, from: Walk, to: Walk, most = 3): Change[] {
  const train = new Set(net.trains), gap = (a: number, b: number) => footSeconds(net.stops[a][2], net.stops[a][3], net.stops[b][2], net.stops[b][3]) * 0.9; // metres in a straight line
  type Way = { route: string; end: number; at: number; cost: number }; // end: where you get on (or off) for good; at: the stop where you change
  const go: Way[] = [], come: Way[] = [], speed = (r: string) => train.has(r) ? 9 : 5; // metres a second, stops included
  for (const [route, stops] of net.lines) {
    let end = -1, cost = Infinity;
    for (let i = 0; i < stops.length; i++) { if (i && end >= 0) { cost += gap(stops[i - 1], stops[i]) / speed(route); go.push({ route, end, at: stops[i], cost }); } const w = from.get(stops[i]); if (w !== undefined && w * 1.5 < cost) { end = stops[i]; cost = w * 1.5; } } // walking counts one and a half times
    end = -1; cost = Infinity;
    for (let i = stops.length - 1; i >= 0; i--) { if (i < stops.length - 1 && end >= 0) { cost += gap(stops[i], stops[i + 1]) / speed(route); come.push({ route, end, at: stops[i], cost }); } const w = to.get(stops[i]); if (w !== undefined && w * 1.5 < cost) { end = stops[i]; cost = w * 1.5; } }
  }
  const cell = (i: number, y = 0, x = 0) => `${Math.floor(net.stops[i][2] / 0.0027) + y},${Math.floor(net.stops[i][3] / 0.0043) + x}`, near = new Map<string, Way[]>(); // squares of 300 m
  for (const c of come) { const k = cell(c.at); near.get(k)?.push(c) ?? near.set(k, [c]); }
  const best = new Map<string, { cost: number; change: Change }>();
  for (const g of go) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) for (const c of near.get(cell(g.at, y, x)) ?? []) {
    if (c.route === g.route) continue;
    const walk = g.at === c.at ? 0 : footSeconds(net.stops[g.at][2], net.stops[g.at][3], net.stops[c.at][2], net.stops[c.at][3]);
    if (walk > 240) continue;
    const cost = g.cost + c.cost + walk * 1.5, k = g.route + "/" + c.route, old = best.get(k);
    if (!old || cost < old.cost) best.set(k, { cost, change: { first: { route: g.route, from: g.end, to: g.at, walk: 0 }, second: { route: c.route, from: c.at, to: c.end, walk: 0 }, walk } });
  }
  const all = [...best.values()].sort((a, b) => a.cost - b.cost);
  return all.filter(c => c.cost < 1.6 * all[0].cost + 300).slice(0, most).map(c => c.change);
}

export type Ask = { now: number; by: number; want: number; from: Walk; to: Walk };
/** Every bus of one line between two stops, with what we know about it. */
function legs(net: Network, boards: Boards, p: Pair, since: number) {
  const on = boards.get(net.stops[p.from][0]), off = boards.get(net.stops[p.to][0]), paper = net.trains.includes(p.route) ? TRAIN_TIMETABLE : 0, seen = new Set<string>(), out: { trip: string; to: string; live: boolean; leg: Leg }[] = [];
  if (on && off) for (const x of on.arrivals) {
    if (x.route !== p.route || x.t < since) continue;
    const y = off.arrivals.find(y => y.trip === x.trip && y.seq > x.seq && y.t >= x.t && y.t < x.t + 10800), id = `${x.trip}/${Math.round(x.t / 43200)}`;
    if (!y || seen.has(id)) continue;
    seen.add(id); const live = !!(x.live && y.live);
    out.push({ trip: x.trip, to: x.to, live, leg: { bus: x.t, arrive: y.t, on: live ? x.live : paper, off: live ? y.live : paper, asOf: live ? Math.min(on.asOf, off.asOf) : 0 } });
  }
  return out;
}
/** What a rider wants to know about one way of going, once we can say how likely it is for any start and deadline. */
function describe(ask: Ask, walkOn: number, walkOff: number, bus: number, arrive: number, odds: (at: number, by: number) => number) {
  const by = ask.by - walkOff, f = (leave: number) => odds(leave + walkOn, by), at = last(a => odds(a, by), bus, ask.want), now = ask.now + walkOn;
  let lo = 0, hi = 121; // half minutes after the expected arrival; 121 = no time in the next hour is sure
  while (lo < hi) { const mid = (lo + hi) >> 1; if (odds(now, arrive + mid * 30) >= ask.want) hi = mid; else lo = mid + 1; }
  const sure = arrive + lo * 30;
  return { leaveBy: at === null ? null : at - walkOn, chance: f, chanceNow: f(ask.now), sureBy: lo < 121 ? sure + walkOff : Infinity,
    sureLeave: Math.max(ask.now, (last(a => odds(a, sure), bus, ask.want) ?? 0) - walkOn), bestLeave: Math.max(ask.now, (last(a => odds(a, by), bus, f(ask.now) - 0.01) ?? 0) - walkOn) };
}
export function rides(net: Network, m: Model, ps: Pair[], boards: Boards, ask: Ask, cs: Change[] = []): Ride[] {
  const out = new Map<string, Ride>(), id = (i: number) => net.stops[i][0];
  for (const p of ps) for (const { trip, to, live, leg } of legs(net, boards, p, ask.now - 60)) {
    const k = `${trip}/${Math.round(leg.bus / 43200)}`, on = ask.from.get(p.from)!, off = ask.to.get(p.to)!;
    if (!out.has(k)) out.set(k, { trip, route: p.route, to, from: id(p.from), dest: id(p.to), live, ...leg, arrive: leg.arrive + off, ...describe(ask, on, off, leg.bus, leg.arrive, (at, by) => chance(m, leg, at, by)) });
  }
  for (const c of cs) {
    const on = ask.from.get(c.first.from)!, off = ask.to.get(c.second.to)!, next = legs(net, boards, c.second, ask.now);
    for (const { trip, to, live, leg } of legs(net, boards, c.first, ask.now - 60).slice(0, 8)) {
      const at = leg.arrive + c.walk + SLACK, can = next.filter(n => n.leg.bus > at - 600).slice(0, 4), then = can.find(n => early(m, n.leg.bus - n.leg.asOf, n.leg.on, at - n.leg.bus) < 0.5); // the one you will most likely be on
      if (!then) continue;
      const known = new Map<number, number>(), rest = (by: number) => known.get(by) ?? known.set(by, onward(m, leg, can.map(n => n.leg), c.walk, by)).get(by)!;
      const way = describe(ask, on, off, leg.bus, then.leg.arrive, (at, by) => both(m, leg, rest(by), at));
      out.set(`${trip}/${c.second.route}/${Math.round(leg.bus / 43200)}`, { trip, route: c.first.route, to, from: id(c.first.from), dest: id(c.first.to), live, ...leg, arrive: then.leg.arrive + off, ...way,
        then: { route: c.second.route, to: then.to, bus: then.leg.bus, arrive: then.leg.arrive, board: id(c.second.from), off: id(c.second.to), walk: c.walk, live: then.live, off_at: leg.arrive } });
    }
  }
  return [...out.values()].sort((a, b) => a.bus - b.bus);
}

export type Answer =
  | { kind: "go"; ride: Ride; leaveAt: number; odds: number; others: Ride[] }   // keeps the promise
  | { kind: "hurry"; ride: Ride; leaveAt: number; odds: number; others: Ride[] } // too late for the promise, still possible
  | { kind: "late"; ride: Ride | null; others: Ride[] };                         // probably cannot make it; here is when you could
/** A change of bus is a nuisance: it has to save five minutes, or one chance in twenty, to be worth it. */
const HASSLE = 300, fuss = (r: Ride) => r.then ? 1 : 0;
export function answer(list: Ride[], now: number): Answer {
  const ok = list.filter(r => r.leaveBy !== null && r.leaveBy >= now - 20).sort((a, b) => b.leaveBy! - fuss(b) * HASSLE - a.leaveBy! + fuss(a) * HASSLE);
  if (ok.length) { const r = ok[0], at = Math.max(now, r.leaveBy!); return { kind: "go", ride: r, leaveAt: at, odds: r.chance(at), others: ok.slice(1, 4) }; }
  // Better than a coin toss is worth trying for. Below that, the honest answer is a time you can keep.
  const maybe = list.filter(r => r.chanceNow >= 0.5).sort((a, b) => b.chanceNow - fuss(b) * 0.05 - a.chanceNow + fuss(a) * 0.05);
  if (maybe.length) return { kind: "hurry", ride: maybe[0], leaveAt: maybe[0].bestLeave, odds: maybe[0].chance(maybe[0].bestLeave), others: maybe.slice(1, 4) };
  const next = list.filter(r => r.sureBy < Infinity).sort((a, b) => a.sureBy + fuss(a) * HASSLE - b.sureBy - fuss(b) * HASSLE);
  return { kind: "late", ride: next[0] ?? null, others: next.slice(1, 4) };
}

/** "19 in 20", always rounded down. */
export const inTwenty = (p: number) => Math.min(20, Math.floor(p * 20 + 1e-6));

/** Where 20 equally likely buses would fall, in seconds after the predicted time. */
export function twenty(m: Model, r: Leg): number[] {
  const cs = curves(m, r.bus - r.asOf, r.on), at = (p: number) => cs.reduce((s, [c, w]) => {
    let i = 1; while (m.grid[i] < p) i++;
    return s + w * (c.q[i - 1] + (p - m.grid[i - 1]) / (m.grid[i] - m.grid[i - 1]) * (c.q[i] - c.q[i - 1]));
  }, 0);
  return Array.from({ length: 20 }, (_, i) => at((i + 0.5) * 5));
}

/** Phones can have wrong clocks or old Alberta rules, so we do the sum ourselves. */
export function clock(t: number, offset: number) {
  const s = ((Math.floor(t) + offset) % 86400 + 86400) % 86400, h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
