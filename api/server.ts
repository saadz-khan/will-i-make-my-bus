import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { open } from "../ops/db.ts";
import * as m from "../ops/metrics.ts";
import { Store } from "./boards.ts";
import { JsonFile } from "./files.ts";
import { isId, readWatch, remove, save } from "./watches.ts";

const env = process.env, BOARDS = env.BOARDS ?? "/data/snap/boards.bin", DIR = BOARDS.slice(0, BOARDS.lastIndexOf("/") + 1);
const live = new Store(BOARDS, env.PEER && env.PEER + "/internal/boards"), days = [0, 1, 2, 3, 4, 5, 6].map(d => new Store(`${DIR}day-${d}.bin`)); // by weekday, Monday first
const LEARNED = env.LEARNED ?? "/data/model/";
const files: Record<string, JsonFile> = { network: new JsonFile(DIR + "network.json"), model: new JsonFile(DIR + "model.json", LEARNED + "model.json", new URL("../model/first/model.json", import.meta.url)), score: new JsonFile(LEARNED + "score.json", new URL("../model/first/score.json", import.meta.url)) };
const db = env.DATABASE_URL
  ? open(env.DATABASE_URL, 10) : null;

// Fresh for 10 s at the edge, old copy shown while refreshing, old copy kept 10 min if we are down.
// Never add s-maxage or must-revalidate: Cloudflare then stops serving the old copy.
const BOARD = "public, max-age=10, stale-while-revalidate=20, stale-if-error=600";
const SLOW = "public, max-age=600, stale-while-revalidate=600, stale-if-error=86400"; // things that change once a day
const PUBLIC = "/v1/calgary/", WAITING_MAX = 100;
let waiting = 0, draining = false;

m.describe("api_requests_total", "counter", "Answers by kind of request and status code.");
m.describe("api_seconds", "histogram", "Time to answer, measured in the API.");
m.describe("boards_data_age_seconds", "gauge", "Age of the city data behind the current answers. NaN means timetable only.");
m.describe("boards_built_age_seconds", "gauge", "Time since the collector last wrote answers.");
m.describe("boards_rejected_total", "gauge", "Damaged answer files refused.");
m.describe("timetable_days_left", "gauge", "Days until the city's timetable runs out.");
m.gauge("timetable_days_left", () => files.network.until === null ? null : Math.round((files.network.until - Date.now() / 1000) / 86400));
m.describe("watch_requests_waiting", "gauge", "Requests waiting for the database.");
const age = (k: "asOf" | "builtAt") => { const b = live.current; return b?.[k] ? Date.now() / 1000 - b[k] : null; };
m.gauge("boards_data_age_seconds", () => age("asOf")); m.gauge("boards_built_age_seconds", () => age("builtAt"));
m.gauge("boards_rejected_total", () => live.rejected);
m.describe("boards_showing_ratio", "gauge", "Share of the timetable's next 90 minutes that riders can see."); m.gauge("boards_showing_ratio", () => live.current?.showing ?? null);
m.describe("boards_borrowed", "gauge", "1 while we use the other machine's answers because our own collector is behind."); m.gauge("boards_borrowed", () => +live.borrowed);
 m.gauge("watch_requests_waiting", () => waiting);

function send(res: ServerResponse, code: number, body: string | Buffer, cache = "no-store", extra: Record<string, string> = {}) {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(body as any), "cache-control": cache, ...extra });
  res.end(body);
}
const fail = (res: ServerResponse, code: number, message: string, extra = {}) => send(res, code, JSON.stringify({ error: message }), "no-store", extra);
const notYet = (res: ServerResponse) => fail(res, 503, "Starting up. Try again in a moment.", { "retry-after": "2" });

function tagged(req: IncomingMessage, res: ServerResponse, body: Buffer, tag: string, cache: string) {
  if (req.headers["if-none-match"] === tag) { res.writeHead(304, { etag: tag, "cache-control": cache }); return void res.end(); }
  send(res, 200, body, cache, { etag: tag });
}
function group(req: IncomingMessage, res: ServerResponse, s: Store, n: string, cache: string) {
  // No answers loaded yet is OUR problem (503: try another copy), never "no such group" (404: gets cached for everyone).
  // A weekday we do not hold is different: we are up and sure, so let the cache remember it.
  if (!live.current || (s === live && !s.current)) return notYet(res);
  if (!s.current) return send(res, 404, '{"error":"No timetable for that day."}', "public, max-age=60");
  const b = s.get(n);
  if (!b) return send(res, 404, '{"error":"No such group."}', "public, max-age=60");
  tagged(req, res, b, `"${s.current.version}"`, cache);
}

async function readBody(req: IncomingMessage, limit = 4096) {
  const parts: Buffer[] = [];
  let n = 0;
  for await (const p of req) { n += p.length; if (n > limit) throw new Error("too large"); parts.push(p); }
  return JSON.parse(Buffer.concat(parts).toString());
}

async function watch(req: IncomingMessage, res: ServerResponse, id: string) {
  if (!isId(id)) return fail(res, 400, "The watch id must be a UUID.");
  if (!db) return fail(res, 503, "Warnings are off right now. Bus times still work.", { "retry-after": "60" });
  if (waiting >= WAITING_MAX) return fail(res, 503, "Busy. Try again in a few seconds.", { "retry-after": String(2 + Math.floor(Math.random() * 8)) });
  waiting++;
  try {
    if (req.method === "DELETE") { await remove(db, id); return send(res, 200, "{}"); }
    let body;
    try { body = await readBody(req); } catch { return fail(res, 400, "Send a JSON object under 4 KB."); }
    const w = readWatch(body, Date.now() / 1000);
    if (typeof w === "string") return fail(res, 400, w);
    if (await save(db, id, w) === "too many") return fail(res, 429, "This phone already has 20 warnings. Remove one first.");
    send(res, 200, "{}");
  } catch (e) {
    console.error(JSON.stringify({ event: "warning not saved", why: String((e as Error).message).slice(0, 120) })); // never log the push address
    fail(res, 503, "Warnings are off right now. Bus times still work.", { "retry-after": String(5 + Math.floor(Math.random() * 25)) });
  } finally { waiting--; }
}

function answer(req: IncomingMessage, res: ServerResponse): string {
  const url = req.url!, q = url.indexOf("?"), path = q < 0 ? url : url.slice(0, q), read = req.method === "GET" || req.method === "HEAD";
  if (path.startsWith(PUBLIC)) {
    const p = path.slice(PUBLIC.length);
    if (read && p.startsWith("groups/")) { group(req, res, live, p.slice(7), BOARD); return "board"; }
    if (read && /^days\/[0-6]\/groups\//.test(p)) { group(req, res, days[+p[5]], p.slice(14), SLOW); return "day"; }
    if (read && Object.hasOwn(files, p)) { const f = files[p]; if (f.body) tagged(req, res, f.body, f.tag, SLOW); else notYet(res); return p; }
    if (read && p === "push-key") { send(res, 200, JSON.stringify({ key: db && env.VAPID_PUBLIC || null }), "public, max-age=60"); return p; }
    if (p.startsWith("watches/") && (req.method === "PUT" || req.method === "DELETE")) { void watch(req, res, p.slice(8)); return "watch"; }
  }
  if (path === "/healthz") { send(res, 200, "{}"); return "ops"; }
  // Ready means "has answers". Old data must NOT make us unready, or a city outage would take every copy down at once.
  if (path === "/internal/boards") { // for the other machine only: the front never passes this on
    const b = live.borrowed ? null : live.file; // never pass on what we borrowed ourselves
    if (b) tagged(req, res, b, `"${live.current!.version}"`, "no-store"); else notYet(res);
    return "ops";
  }
  if (path === "/readyz") { if (live.current && files.network.body && !draining) send(res, 200, "{}"); else fail(res, 503, "not ready"); return "ops"; }
  if (path === "/metrics") { const t = m.text(); res.writeHead(200, { "content-type": "text/plain; version=0.0.4" }); res.end(t); return "ops"; }
  fail(res, 404, "Not found.");
  return "unknown";
}

const server = createServer({ keepAliveTimeout: 65_000, headersTimeout: 15_000, requestTimeout: 15_000, connectionsCheckingInterval: 1_000 }, (req, res) => {
  const t = process.hrtime.bigint(), kind = answer(req, res);
  const done = () => { m.add("api_requests_total", { kind, code: String(res.statusCode) }); if (kind !== "ops") m.observe("api_seconds", Number(process.hrtime.bigint() - t) / 1e9); };
  if (res.writableEnded) done(); else res.once("close", done);
});
server.maxConnections = 10_000;

const slow = [...days, ...Object.values(files)];
await Promise.all([live, ...slow].map(s => s.refresh()));
setInterval(() => live.refresh(), 1000).unref();
setInterval(() => slow.forEach(s => s.refresh()), 5000).unref();
server.listen(Number(env.PORT ?? 8080), () => console.log(JSON.stringify({ event: "listening" })));

process.on("SIGTERM", () => { // leave the pool first, then stop
  draining = true;
  setTimeout(() => { server.close(() => process.exit(0)); server.closeIdleConnections(); setTimeout(() => process.exit(0), 10_000).unref(); }, Number(env.DRAIN_MS ?? 5000));
});
