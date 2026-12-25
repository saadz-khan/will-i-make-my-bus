// "Warn me if this bus changes." The only requests that touch the database.
import type { Db } from "../ops/db.ts";

const HOSTS = (process.env.PUSH_HOSTS ?? "fcm.googleapis.com,web.push.apple.com,updates.push.services.mozilla.com,.notify.windows.com").split(",");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const isId = (s: string) => UUID.test(s);

export function allowedPush(endpoint: unknown): boolean {
  // Riders hand us an address to call. Only real push services are allowed, or strangers could aim us at anything.
  try {
    const u = new URL(String(endpoint));
    const okScheme = u.protocol === "https:" || process.env.PUSH_INSECURE === "1";
    return okScheme && !u.username && String(endpoint).length < 1000 &&
      HOSTS.some(h => (h.startsWith(".") ? u.hostname.endsWith(h) : u.hostname === h));
  } catch { return false; }
}

export type Watch = { trip: string; stop: string; told: number; push: string };
export function readWatch(x: any, now: number): Watch | string {
  if (!x || typeof x !== "object") return "Send a JSON object.";
  if (!/^\d{1,12}$/.test(x.trip)) return "trip must be a trip number from a board.";
  if (!/^\w{1,12}$/.test(x.stop)) return "stop must be a stop number.";
  if (!Number.isInteger(x.told) || x.told < now - 60 || x.told > now + 86400) return "told must be a time within the next 24 hours.";
  if (!allowedPush(x.push)) return "push must be an address from your browser's push service.";
  return { trip: x.trip, stop: x.stop, told: x.told, push: x.push };
}

// Same id twice = same watch, so a phone can safely retry after a dropped connection.
export async function save(db: Db, id: string, w: Watch): Promise<"saved" | "too many"> {
  const r = await db.query(
    `insert into watches (id, trip, stop, told, push)
     select $1, $2, $3, $4, $5 where (select count(*) from watches where push = $5 and id <> $1) < 20
     on conflict (id) do update set trip = excluded.trip, stop = excluded.stop, told = excluded.told, push = excluded.push
     returning id`, [id, w.trip, w.stop, w.told, w.push]);
  return r.rowCount ? "saved" : "too many";
}
export const remove = (db: Db, id: string) => db.query("delete from watches where id = $1", [id]);
