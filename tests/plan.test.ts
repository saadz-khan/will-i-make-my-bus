// The sums the phone does. No browser, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { answer, below, chance, changes, clock, groupOf, inTwenty, latest, latestChange, near, onward, pairs, rides, twenty, type Boards, type Model, type Network } from "../shared/plan.ts";
import { aboard, follow } from "../web/src/going.ts";
import { nice, placesOf, search, sign } from "../web/src/data.ts";

const m: Model = JSON.parse(readFileSync(new URL("fixtures/model.json", import.meta.url), "utf8")), N = 1_800_000_000;
const net: Network = { day: "", days: [], offset: -21600, trains: [], stops: [["1", "NB A ST NW @ 1 AV NW", 51, -114], ["2", "SB A ST NW @ 1 AV NW", 51.0002, -114], ["3", "EB C RD @ D DR", 51.1, -114], ["4", "WB LOOP", 51.05, -114]], lines: [["9", [0, 3, 2]], ["9", [2, 3, 1]], ["5", [3, 0]]] };
const from = near(net, 51, -114, 600), to = near(net, 51.1, -114, 600), ps = pairs(net, from, to);
const boards = (bus: number, end: number, live = 3): Boards => new Map([["1", { asOf: N, arrivals: [{ t: bus, route: "9", to: "D", trip: "t", seq: 1, live }] }], ["3", { asOf: N, arrivals: [{ t: end - 86400, route: "9", to: "D", trip: "t", seq: 3, live }, { t: end, route: "9", to: "D", trip: "t", seq: 3, live }] }]]);
const ask = (by: number, want = 0.95) => ({ now: N, by, want, from, to });

test("phone and server agree on the group", () => { assert.equal(groupOf("6815"), groupOf("6815")); for (const s of ["1", "6815", "9999"]) assert.ok(groupOf(s) >= 0 && groupOf(s) < 512); });
test("only lines that go the right way count", () => { assert.deepEqual(ps.map(p => [p.route, p.from, p.to]), [["9", 0, 2]]); });
test("the share of early buses never falls as you wait longer", () => { for (const c of Object.values(m.leads)) for (let x = -2000, last = 0; x < 2000; x += 7) { const p = below(c, m.grid, x); assert.ok(p >= last && p <= 1); last = p; } });
test("a later deadline never hurts, and leaving later never helps", () => {
  const r = { bus: N + 900, arrive: N + 2000, asOf: N, on: 3, off: 3 };
  for (let d = 0; d < 1200; d += 60) assert.ok(chance(m, r, r.bus - 300, r.arrive + d + 60) >= chance(m, r, r.bus - 300, r.arrive + d) - 1e-9);
  for (let d = -900; d < 600; d += 30) assert.ok(chance(m, r, r.bus + d, r.arrive + 900) >= chance(m, r, r.bus + d + 30, r.arrive + 900) - 1e-9);
});
test("older news needs more room", () => { const r = { bus: N + 600, arrive: N + 1500, on: 3, off: 3 }; assert.ok(latest(m, { ...r, asOf: N - 540 }, N + 2700, 0.95)! <= latest(m, { ...r, asOf: N }, N + 2700, 0.95)!); });
test("the promise is kept at the exact moment it names", () => { const [r] = rides(net, m, ps, boards(N + 1200, N + 2400), ask(N + 3600)); assert.ok(r.leaveBy! > N && r.chance(r.leaveBy!) >= 0.95 && r.chance(r.leaveBy! + 60) < 0.955); });
test("the same trip number on another day is not this bus", () => { const [r] = rides(net, m, ps, boards(N + 1200, N + 2400), ask(N + 3600)); assert.equal(Math.round(r.arrive - r.bus), 1200); });
test("three honest answers: go, not certain, probably not", () => {
  const at = (by: number) => answer(rides(net, m, ps, boards(N + 1200, N + 2400), ask(by)), N);
  assert.equal(at(N + 3600).kind, "go"); const h = at(N + 2580); assert.equal(h.kind, "hurry"); assert.ok(h.kind === "hurry" && h.odds >= 0.45 && h.leaveAt > N + 300, "no rushing when leaving later is as good");
  const l = at(N + 1500); assert.equal(l.kind, "late"); assert.ok(l.kind === "late" && l.ride!.sureBy > N + 2400 && l.ride!.chance(l.ride!.sureLeave) < 0.5);
  assert.equal(answer([], N).kind, "late");
});
test("a bus you can't reach in time is not offered as a sure thing", () => { const a = answer(rides(net, m, ps, boards(N + 5, N + 1200), ask(N + 3000)), N); assert.notEqual(a.kind, "go"); });
test("odds are rounded down, never up", () => { assert.equal(inTwenty(0.949), 18); assert.equal(inTwenty(0.95), 19); assert.equal(inTwenty(1), 20); });
test("twenty dots are in order", () => { const d = twenty(m, { bus: N + 900, arrive: 0, asOf: N, on: 3, off: 3 }); assert.equal(d.length, 20); assert.deepEqual(d, [...d].sort((a, b) => a - b)); });
test("clock times use Calgary's rule whatever the phone thinks", () => { assert.equal(clock(1798125820, -21600), "9:23 am"); assert.equal(clock(1798092000, -21600), "12:00 am"); });
test("names people can read and search", () => {
  assert.equal(nice("NB 14 ST NW @ 5 AV NW"), "14 St NW at 5 Av NW"); assert.equal(sign("SOMERSET-BRIDLEWOOD"), "Somerset-Bridlewood");
  const all = placesOf(net); assert.equal(all.length, 3, "both sides of a street are one place"); assert.equal(search(net, all, "a street 1 avenue")[0].label, "A St NW at 1 Av NW"); assert.equal(search(net, all, "zzz").length, 0);
});

// ---- one change of bus: line 1 goes a to b, line 2 goes c (beside b) to d
const net2: Network = { day: "", days: [], offset: -21600, trains: [], stops: [["a", "A", 51, -114], ["b", "B", 51.05, -114], ["c", "C", 51.0505, -114], ["d", "D", 51.1, -114], ["z", "Z", 51.3, -114]], lines: [["1", [0, 1]], ["2", [2, 3]], ["2", [3, 2]]] };
const f2 = near(net2, 51, -114, 600), t2 = near(net2, 51.1, -114, 600), cs2 = changes(net2, f2, t2);
const arr = (t: number, route: string, trip: string, seq: number) => ({ t, route, to: "X", trip, seq, live: 3 });
const boards2 = (gaps: number[]): Boards => new Map([["a", { asOf: N, arrivals: [arr(N + 900, "1", "p", 1)] }], ["b", { asOf: N, arrivals: [arr(N + 1800, "1", "p", 5)] }],
  ["c", { asOf: N, arrivals: gaps.map((g, i) => arr(N + 1800 + g, "2", "q" + i, 1)) }], ["d", { asOf: N, arrivals: gaps.map((g, i) => arr(N + 3000 + g, "2", "q" + i, 5)) }]]);
const ask2 = (by: number, want = 0.95) => ({ now: N, by, want, from: f2, to: t2 });
test("a trip that needs one change is found, the right way round", () => {
  assert.equal(pairs(net2, f2, t2).length, 0); assert.deepEqual(cs2.map(c => [c.first.route, c.first.from, c.first.to, c.second.route, c.second.from, c.second.to]), [["1", 0, 1, "2", 2, 3]]);
  assert.equal(changes(net2, near(net2, 51.3, -114, 600), t2).length, 0, "nothing goes there");
});
test("a tight change is never sold as certain, and a later bus to fall back on helps", () => {
  const leg = (t: number, off: number) => ({ bus: t, arrive: off, asOf: N, on: 3, off: 3 }), first = leg(N + 900, N + 1800), by = N + 6000;
  const tight = onward(m, first, [leg(N + 1870, N + 3000)], 40, by), roomy = onward(m, first, [leg(N + 2400, N + 3500)], 40, by), both = onward(m, first, [leg(N + 1870, N + 3000), leg(N + 2400, N + 3500)], 40, by);
  assert.ok(tight < 0.8, "tight: " + tight); assert.ok(roomy > 0.9, "roomy: " + roomy); assert.ok(both >= roomy - 0.03 && both >= tight, `${both} with both`);
  assert.equal(latestChange(m, first, [leg(N + 1870, N + 3000)], 40, by, 0.95), null);
  for (let d = 0, last = 0; d < 2000; d += 200) { const p = onward(m, first, [leg(N + 2400, N + 3500)], 40, N + 3200 + d); assert.ok(p >= last - 1e-9 && p <= 1, "a later deadline never hurts"); last = p; }
});
test("a change is planned end to end, and only beats a direct bus when it saves time", () => {
  const [r] = rides(net2, m, [], boards2([600, 1500]), ask2(N + 6000), cs2); assert.equal(r.then!.route, "2"); assert.equal(r.then!.bus, N + 2400); assert.ok(r.leaveBy! > N && r.chance(r.leaveBy!) >= 0.95);
  const direct = { ...r, trip: "direct", then: undefined, leaveBy: r.leaveBy! - 200 }, a = answer([r, direct], N); assert.equal(a.ride!.trip, "direct", "200 seconds is not worth a change");
  assert.equal(answer([r, { ...direct, leaveBy: r.leaveBy! - 900 }], N).ride!.trip, "p");
});
test("on the bus: we follow it, and re-plan the change when it runs late", () => {
  const [r] = rides(net2, m, [], boards2([600, 1500]), ask2(N + 6000), cs2), g = follow("x", N + 6000, N, r, 0); assert.equal(g.arrive, N + 1800);
  assert.equal(aboard(net2, boards2([600, 1500]), g, N + 1000).change!.bus, N + 2400);
  const late = boards2([600, 1500]); late.get("b")!.arrivals[0].t = N + 2390; const x = aboard(net2, late, g, N + 1000); assert.equal(x.change!.bus, N + 3300); assert.equal(x.arrive, N + 4500);
  assert.equal(aboard(net2, new Map(), g, N + 1000).arrive, Infinity, "no news: we say we can't see one");
});
