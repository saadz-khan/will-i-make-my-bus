// You pressed "I'm leaving now". From here on we follow your bus instead of planning from your front door.
import type { Boards, Network, Ride } from "../../shared/plan.ts";
export type Going = { id: string; by: number; left: number; trip: string | null; missed: string[]; walkOff: number;
  route: string; on: string; off: string; bus: number; arrive: number; then: { route: string; board: string; off: string; walk: number } | null };
export type Aboard = { arrive: number; live: boolean; change?: { at: number; stop: string; route: string; bus: number | null } };
export const follow = (id: string, by: number, left: number, r: Ride, walkOff: number, missed: string[] = []): Going => ({ id, by, left, trip: r.trip, missed, walkOff, route: r.route, on: r.from, off: r.dest, bus: r.bus,
  arrive: r.then ? r.then.off_at : r.arrive - walkOff, then: r.then ? { route: r.then.route, board: r.then.board, off: r.then.off, walk: r.then.walk } : null });
/** Where the bus you're on will get you, and the bus after it if you change. Falls back to what we last knew. */
export function aboard(net: Network, boards: Boards, g: Going, now: number): Aboard {
  const near = (stop: string, trip: string, t: number) => boards.get(stop)?.arrivals.filter(a => a.trip === trip && Math.abs(a.t - t) < 7200).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0];
  const first = g.trip ? near(g.off, g.trip, g.arrive) : undefined, off = first?.t ?? g.arrive;
  if (!g.then) return { arrive: off + g.walkOff, live: !!first?.live };
  const ready = Math.max(off, Math.min(now, off + 1800)) + g.then.walk + 30, end = (trip: string, t: number) => boards.get(g.then!.off)?.arrivals.find(a => a.trip === trip && a.t > t && a.t < t + 10800);
  const next = boards.get(g.then.board)?.arrivals.find(a => a.route === g.then!.route && a.t >= ready && end(a.trip, a.t));
  return { arrive: next ? end(next.trip, next.t)!.t + g.walkOff : Infinity, live: !!(first?.live && next?.live), change: { at: off, stop: g.then.board, route: g.then.route, bus: next?.t ?? null } };
}
