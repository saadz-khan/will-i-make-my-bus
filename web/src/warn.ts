// "Warn me if my bus changes." The phone keeps the plan; the server gets a bus, a stop and a push address.
import type { Ride } from "../../shared/plan.ts";
export type Saved = { id: string; trip: string; stop: string; told: number; route: string; lead: number; offset: number };
const PLACE = "/kept/warning";
export async function savedWarning(): Promise<Saved | null> { try { return await (await (await caches.open("warning")).match(PLACE))?.json() ?? null; } catch { return null; } }
const keep = async (w: Saved) => (await caches.open("warning")).put(PLACE, new Response(JSON.stringify(w)));

export async function warn(r: Ride, lead: number, offset: number, key: string): Promise<Saved> {
  if (await Notification.requestPermission() !== "granted") throw new Error("Notifications are blocked for this site. Allow them in your browser's settings, then try again.");
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const old = await savedWarning(), w: Saved = { id: crypto.randomUUID(), trip: r.trip, stop: r.from, told: Math.floor(r.bus), route: r.route, lead, offset };
  if (old) await cancel(old); // one bus at a time
  // Same id every time, so asking again is safe. Four tries cover the 10 seconds it takes our spare database to take over.
  let res: Response | null = null;
  for (let i = 0; i < 4; i++) {
    if (i) await new Promise(r => setTimeout(r, 2000 * 1.6 ** i));
    res = await fetch("/v1/calgary/watches/" + w.id, { method: "PUT", body: JSON.stringify({ trip: w.trip, stop: w.stop, told: w.told, push: sub.endpoint }), signal: AbortSignal.timeout(6000) }).catch(() => null);
    if (res && res.status < 500) break; // yes, or a real no
  }
  if (!res?.ok) throw new Error((await res?.json().catch(() => null))?.error ?? "Couldn't set the warning. Try again in a minute.");
  await keep(w);
  return w;
}
export async function cancel(w: Saved) {
  await (await caches.open("warning")).delete(PLACE);
  await fetch("/v1/calgary/watches/" + w.id, { method: "DELETE", signal: AbortSignal.timeout(6000) }).catch(() => {}); // it also ends by itself after the bus
}
