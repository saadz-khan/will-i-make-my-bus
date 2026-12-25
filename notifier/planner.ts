// Watches for new answers and decides who to warn. Safe to run twice.
import { Store, type Boards } from "../api/boards.ts";
import * as m from "../ops/metrics.ts";
import { open } from "../ops/db.ts";
import { serve } from "../ops/serve.ts";
import { plan, tidy, type Bus } from "./plan.ts";

export function busesFor(b: Boards, wanted: { trip: string; stop: string }[]): Bus[] {
  const want = new Set(wanted.map(w => w.trip + "/" + w.stop)), gone = new Set(b.cancelled), out: Bus[] = [];
  for (const w of wanted) if (gone.has(w.trip)) out.push({ ...w, t: 0, cancelled: true });
  for (const [from, len] of b.index.values()) {
    const g = JSON.parse(b.body.toString("utf8", from, from + len));
    for (const stop in g.stops) for (const a of g.stops[stop])
      if (a.live && want.has(a.trip + "/" + stop) && !gone.has(a.trip)) out.push({ trip: a.trip, stop, t: a.t });
  }
  return out;
}

if (import.meta.main) {
  const db = open(process.env.DATABASE_URL!, 3);
  const store = new Store(process.env.BOARDS ?? "/data/snap/boards.bin");
  let done = "", stop = false, oldest: number | null = null, watching = 0, planned = Date.now() / 1000;
  m.describe("watches", "gauge", "Riders waiting for news of a bus."); m.gauge("watches", () => watching);
  m.describe("oldest_unsent_warning_seconds", "gauge", "How long the oldest unsent warning has waited."); m.gauge("oldest_unsent_warning_seconds", () => oldest);
  m.describe("planner_idle_seconds", "gauge", "Time since we last checked who to warn."); m.gauge("planner_idle_seconds", () => Date.now() / 1000 - planned);
  serve();
  process.on("SIGTERM", () => { stop = true; });
  while (!stop) {
    try {
      await store.refresh();
      const b = store.current, now = Date.now() / 1000;
      if (b && b.version !== done && b.asOf > now - 180) { // never wake anyone over old news
        const wanted = (await db.query("select distinct trip, stop from watches where told between $1 and $2", [Math.floor(now), Math.floor(now) + 5400])).rows;
        const n = wanted.length ? await plan(db, busesFor(b, wanted), now) : 0;
        await tidy(db);
        done = b.version; watching = wanted.length;
        console.log(JSON.stringify({ event: "planned", watching: wanted.length, queued: n, ms: Math.round(Date.now() - now * 1000) }));
      }
      oldest = Number((await db.query("select coalesce(extract(epoch from now() - (select min(w.at) from (select free_at as at from outbox where state = 'due') w)), 0) as s")).rows[0].s);
      planned = Date.now() / 1000; // looked, even if the city had nothing new: a quiet city is not a stuck planner
    } catch (e) { console.error(JSON.stringify({ event: "plan failed", why: String(e).slice(0, 200) })); }
    await new Promise(r => setTimeout(r, 1000));
  }
  await db.end();
}
