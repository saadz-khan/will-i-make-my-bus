// After each snapshot: which riders need to hear something? One set-based step, all or nothing.
import type { Db } from "../ops/db.ts";

export type Bus = { trip: string; stop: string; t: number; cancelled?: boolean };
export const EARLIER = 90; // seconds a bus must move forward before we disturb anyone

export async function plan(db: Db, buses: Bus[], now: number): Promise<number> {
  const c = await db.connect(); let broken = false;
  try {
    await c.query("begin");
    // Only one planner at a time. A second copy simply skips this round.
    const lock = await c.query("select pg_try_advisory_xact_lock(7271) as ok");
    if (!lock.rows[0].ok) { await c.query("rollback"); return -1; }
    const r = await c.query(
      `with bus as (select * from unnest($1::text[], $2::text[], $3::bigint[], $4::bool[]) as b(trip, stop, t, gone)),
       -- a loop route can pass the same stop twice: compare with the visit the rider is waiting for
       near as (select distinct on (w.id) w.id, b.t, b.gone from watches w join bus b using (trip, stop)
                where w.told > $5 order by w.id, abs(b.t - w.told)),
       hit as (select w.id, w.push, w.told, n.t, n.gone from watches w join near n using (id)
               where n.gone or n.t <= w.told - $6 for update of w),
       queued as (insert into outbox (watch, push, kind, told_before, t, good_until)
               select id, push, case when gone then 'cancelled' else 'earlier' end, told, t,
                      to_timestamp(case when gone then told else t end) from hit
               on conflict do nothing returning 1),
       moved as (update watches w set told = h.t from hit h where w.id = h.id and not h.gone returning 1),
       ended as (delete from watches w using hit h where w.id = h.id and h.gone returning 1)
       select count(*)::int as n from queued`,
      [buses.map(b => b.trip), buses.map(b => b.stop), buses.map(b => b.t), buses.map(b => !!b.cancelled), Math.floor(now), EARLIER]);
    await c.query("commit");
    return r.rows[0].n;
  } catch (e) { await c.query("rollback").catch(() => { broken = true; }); throw e; } finally { c.release(broken); }
}

export async function tidy(db: Db) {
  await db.query("delete from watches where told < extract(epoch from now()) - 3600");
  await db.query("delete from outbox where done_at < now() - interval '7 days'");
}
