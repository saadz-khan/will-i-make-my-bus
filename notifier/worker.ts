// Sends queued warnings. Any number of copies can run, and any copy can die at any moment.
import { createPrivateKey, sign } from "node:crypto";
import { Agent, request as http } from "node:http";
import { request as https } from "node:https";
import * as m from "../ops/metrics.ts";
import { open } from "../ops/db.ts";
import { serve } from "../ops/serve.ts";

const env = process.env, LEASE = Number(env.LEASE_S ?? 15), BATCH = Number(env.BATCH ?? 200), LANES = Number(env.LANES ?? 100);
// A send must finish while our claim still holds, or a second copy sends it too: start by 50%, give up by 90% of the lease.
const LAST_START = LEASE * 500, GIVE_UP = Math.min(5000, LEASE * 400);
const db = open(env.DATABASE_URL!, 2);
const agent = new Agent({ keepAlive: true, maxSockets: LANES });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const resting = new Map<string, number>(); // push service -> rest until

// Proves to the push service who we are. One signature per service lasts 12 hours.
const key = env.VAPID_KEY ? createPrivateKey(env.VAPID_KEY) : null, tokens = new Map<string, { v: string; until: number }>();
function who(origin: string): string | undefined {
  if (!key) return;
  const old = tokens.get(origin), now = Date.now() / 1000;
  if (old && old.until > now + 600) return old.v;
  const enc = (x: object) => Buffer.from(JSON.stringify(x)).toString("base64url"), until = Math.floor(now) + 43200;
  const head = `${enc({ typ: "JWT", alg: "ES256" })}.${enc({ aud: origin, exp: until, sub: env.VAPID_CONTACT })}`;
  const v = `vapid t=${head}.${sign("sha256", Buffer.from(head), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}, k=${env.VAPID_PUBLIC}`;
  tokens.set(origin, { v, until });
  return v;
}

type Job = { id: string; watch: string; push: string; left: number };
type Result = { id: string; watch: string; what: "sent" | "gone" | "again" | "dropped" | "too late"; wait?: number; at?: number };

function post(j: Job, claimed: number): Promise<Result> {
  return new Promise(finish => {
    const done = (r: Result) => finish({ ...r, at: Date.now() / 1000 });
    const left = j.left - (Date.now() - claimed) / 1000;
    if (left <= 0) return done({ ...j, what: "too late" }); // checked at the last moment, not when we claimed it
    const u = new URL(j.push), rest = resting.get(u.host) ?? 0;
    if (rest > Date.now()) return done({ ...j, what: "again", wait: (rest - Date.now()) / 1000 + Math.random() * 3 });
    const auth = who(u.origin);
    // No body: the phone wakes up and reads the public board. Nothing private passes through the push service.
    const req = (u.protocol === "https:" ? https : http)(u, {
      method: "POST", timeout: GIVE_UP, ...(u.protocol === "http:" ? { agent } : {}),
      headers: { ttl: String(Math.max(0, Math.floor(left))), urgency: "high", topic: j.watch.replaceAll("-", ""), "content-length": "0", ...(auth ? { authorization: auth } : {}) },
    }, res => {
      res.resume();
      const c = res.statusCode!;
      if (c >= 200 && c < 300) return done({ ...j, what: "sent" });
      if (c === 404 || c === 410) return done({ ...j, what: "gone" }); // the rider turned warnings off
      if (c === 429 || c >= 500) {
        const wait = Math.min(60, Number(res.headers["retry-after"]) || 2);
        if (c === 429) resting.set(u.host, Date.now() + wait * 1000);
        return done({ ...j, what: "again", wait: wait + Math.random() * 3 });
      }
      done({ ...j, what: "dropped" });
    });
    req.on("timeout", () => req.destroy(new Error("slow")));
    req.on("error", () => done({ ...j, what: "again", wait: 1 + Math.random() * 3 }));
    req.end();
  });
}

async function round(): Promise<number> {
  await db.query("update outbox set state = 'too late', done_at = now(), push = null where state = 'due' and good_until <= now() and free_at <= now()"); // not one another copy is sending right now
  // Most urgent first. A claimed job frees itself after the lease if this copy dies.
  const { rows } = await db.query<Job>(
    `update outbox set free_at = now() + make_interval(secs => $1), attempts = attempts + 1
     where id in (select id from outbox where state = 'due' and free_at <= now() order by good_until limit $2 for update skip locked)
     returning id, watch, push, extract(epoch from good_until - now())::float as left`, [LEASE, BATCH]);
  if (!rows.length) return 0;
  const out: Result[] = [], todo = [...rows], claimed = Date.now();
  await Promise.all(Array.from({ length: Math.min(LANES, todo.length) }, async () => {
    for (let j; (j = todo.pop());) out.push(Date.now() - claimed > LAST_START ? { ...j, what: "again", wait: 0 } : await post(j, claimed));
  }));
  await db.query(
    `update outbox o set state = case r.what when 'again' then 'due' else r.what end,
       free_at = now() + make_interval(secs => r.wait), done_at = case when r.what = 'again' then null else to_timestamp(r.at) end,
       push = case when r.what = 'again' then o.push end
     from unnest($1::bigint[], $2::text[], $3::float[], $4::float[]) as r(id, what, wait, at) where o.id = r.id and o.state = 'due'`,
    [out.map(r => r.id), out.map(r => r.what), out.map(r => r.wait ?? 0), out.map(r => r.at ?? 0)]);
  for (const r of out) m.add("warnings_total", { result: r.what.replace(" ", "_") });
  const gone = out.filter(r => r.what === "gone").map(r => r.watch);
  if (gone.length) await db.query("delete from watches where id = any($1::uuid[])", [gone]);
  return rows.length;
}

m.describe("warnings_total", "counter", "Warnings by what happened to them.");
serve();
let stop = false;
process.on("SIGTERM", () => { stop = true; });
while (!stop) {
  try { if (!(await round())) await sleep(200); }
  catch (e) { console.error(JSON.stringify({ event: "round failed", why: String(e).slice(0, 200) })); await sleep(1000); }
}
await db.end();
