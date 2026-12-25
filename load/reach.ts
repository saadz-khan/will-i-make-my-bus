// How many trips can we plan?   Random corners across the city, and to the places people really go.
import { readFileSync } from "node:fs"; import { changes, groupOf, near, pairs, type Network } from "../shared/plan.ts";
const net: Network = JSON.parse(readFileSync(process.argv[2], "utf8")); let seed = 9; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, any = () => net.stops[Math.floor(rnd() * net.stops.length)];
const spot = (n: RegExp) => { const s = net.stops.find(s => n.test(s[1])); if (!s) throw new Error("no " + n); return s; };
for (const [name, to] of [["City Hall", () => spot(/city hall/i)], ["University", () => spot(/university/i)], ["another random corner", any]] as [string, () => any][]) { let one = 0, two = 0, ms = 0; const N = 400;
  for (let i = 0; i < N; i++) { const a = any(), b = to(), f = near(net, a[2], a[3], 900, 40), t = near(net, b[2], b[3], 900, 40); if (pairs(net, f, t).length) { one++; continue; } const s = performance.now(); if (changes(net, f, t).length) two++; ms = Math.max(ms, performance.now() - s); }
  console.log(`to ${name}: one bus ${(100 * one / N).toFixed(0)}%, with one change ${(100 * (one + two) / N).toFixed(0)}%, slowest search ${ms.toFixed(0)} ms`); }
// How many groups of stops does one phone ask for every 20 seconds?
{ let sum = 0, n = 0, most = 0; for (let i = 0; i < 1500; i++) { const a = any(), b = rnd() < 0.5 ? spot(/city hall/i) : any(), f = near(net, a[2], a[3], 900, 40), t = near(net, b[2], b[3], 900, 40), ps = pairs(net, f, t, 6), cs = changes(net, f, t, ps.length ? 2 : 3), all = [...ps, ...cs.flatMap(c => [c.first, c.second])]; if (!all.length) continue;
  const g = new Set(all.flatMap(p => [groupOf(net.stops[p.from][0]), groupOf(net.stops[p.to][0])])).size; sum += g; n++; most = Math.max(most, g); } console.log(`groups asked for per round: ${(sum / n).toFixed(1)} on average, ${most} at most`); }
