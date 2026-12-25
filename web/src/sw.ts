// Opens without a signal, and turns an empty push into a useful sentence.
import { clock, groupOf } from "../../shared/plan.ts";
import type { Saved } from "./warn.ts";
declare const SHELL: string[], BUILD: string;
const sw = (globalThis as any).ServiceWorkerGlobalScope ? self as any : { addEventListener() {} }, CACHE = sw.registration ? "app-" + BUILD : "", DATA = "data-2";

sw.addEventListener("install", (e: any) => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => sw.skipWaiting())));
sw.addEventListener("activate", (e: any) => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => (k.startsWith("app-") && k !== CACHE) || (k.startsWith("data-") && k !== DATA)).map(k => caches.delete(k)))).then(() => sw.clients.claim())));

// A slow phone must never throw away a half-finished download: it would start from zero for ever. So we never cancel.
// If the answer takes too long we show the saved copy, say how old it is, and let the download finish for next time.
const keepCopy = async (c: Cache, req: Request, r: Response) => { const h = new Headers(r.headers); h.set("x-kept-at", String(Date.now())); await c.put(req, new Response(await r.blob(), { status: r.status, headers: h })); };
const saved = (r: Response, failed = false) => { const h = new Headers(r.headers); if (failed) h.set("x-offline", "1"); h.set("x-saved", String(Math.round((Date.now() - Number(h.get("x-kept-at") ?? 0)) / 1000))); return new Response(r.body, { status: r.status, headers: h }); };
const loading = new Map<string, Promise<Response>>(); // the same thing is never downloaded twice at once
async function freshFirst(e: any, live: boolean): Promise<Response> {
  const req: Request = e.request, c = await caches.open(DATA), old = await c.match(req);
  let job = loading.get(req.url);
  if (!job) {
    job = fetch(req).then(async r => { if (r.ok) await keepCopy(c, req, r.clone()); return r; }).finally(() => loading.delete(req.url));
    loading.set(req.url, job); e.waitUntil(job.catch(() => {}));
  }
  const fresh = job.then(r => r.ok || !old ? r.clone() : saved(old, true), err => { if (old) return saved(old, true); throw err; });
  // Live times are worth two seconds. Stops, timetables and curves change slowly, so an hour-old copy is shown at once and renewed behind it.
  const age = old ? Date.now() - Number(old.headers.get("x-kept-at") ?? 0) : 0, patience = live ? 2000 : age < 3600000 ? 0 : 1500;
  return old ? Promise.race([fresh, new Promise<Response>(ok => setTimeout(ok, patience)).then(() => saved(old.clone()))]) : fresh;
}
sw.addEventListener("fetch", (e: any) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (u.pathname.startsWith("/v1/")) return e.respondWith(freshFirst(e, /\/calgary\/groups\//.test(u.pathname)));
  e.respondWith(caches.match(e.request.mode === "navigate" ? "/" : e.request).then(r => r ?? fetch(e.request)));
});

export async function message(w: Saved | null): Promise<[string, string]> {
  if (!w) return ["Your bus changed", "Open the app for the new time."];
  try {
    const g = await (await fetch("/v1/calgary/groups/" + groupOf(w.stop), { signal: AbortSignal.timeout(8000) })).json();
    const a = g.stops[w.stop].filter((a: any) => a.trip === w.trip).sort((a: any, b: any) => Math.abs(a.t - w.told) - Math.abs(b.t - w.told))[0];
    if (!a) return [`Route ${w.route} is no longer coming`, "Open the app for the next best bus."];
    const sooner = Math.round((w.told - a.t) / 60);
    return [`Route ${w.route} is ${sooner} min early`, `Now due ${clock(a.t, w.offset)}. Leave by ${clock(a.t - w.lead, w.offset)}.`];
  } catch { return [`Route ${w.route} changed`, "Open the app for the new time."]; }
}
sw.addEventListener("push", (e: any) => e.waitUntil((async () => {
  const w = await caches.open("warning").then(c => c.match("/kept/warning")).then(r => r?.json() ?? null).catch(() => null);
  const [title, body] = await message(w);
  await sw.registration.showNotification(title, { body, tag: "bus", renotify: true, icon: "/icon-192.png" });
})()));
sw.addEventListener("notificationclick", (e: any) => { e.notification.close(); e.waitUntil(sw.clients.openWindow("/")); });
