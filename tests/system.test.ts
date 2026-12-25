// Needs DATABASE_URL (a throwaway Postgres). Run with: node --test tests/
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test, before, after } from "node:test";
import { spawn } from "node:child_process";
import pg from "pg";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse, Store } from "../api/boards.ts";
import { open } from "../ops/db.ts";
import { allowedPush, readWatch, save } from "../api/watches.ts";
import { migrate } from "../notifier/migrate.ts";
import { plan } from "../notifier/plan.ts";
import { busesFor } from "../notifier/planner.ts";

const file = (groups: object[], extra = {}) => {
  const parts = groups.map(g => Buffer.from(JSON.stringify(g))), body = Buffer.concat(parts), index: any = {};
  let off = 0; parts.forEach((p, i) => { index[i] = [off, p.length]; off += p.length; });
  return Buffer.concat([Buffer.from(JSON.stringify({ v: 1, asOf: 1, builtAt: 1, bytes: off, sha256: createHash("sha256").update(body).digest("hex"), index, ...extra }) + "\n"), body]);
};
const id = (n: number) => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`, now = Math.floor(Date.now() / 1000), T = now + 1800;
let db: pg.Pool;
before(async () => { db = new pg.Pool({ connectionString: process.env.DATABASE_URL }); await db.query("drop table if exists watches, outbox, migrations"); await Promise.all([migrate(db), migrate(db)]); });
after(() => db.end());
const reset = () => db.query("truncate watches, outbox");
const add = (n: number, told = T, push = "https://push/a" + n) => save(db, id(n), { trip: "7", stop: "100", told, push });
const queue = async () => (await db.query("select watch, kind, t::int from outbox order by id")).rows;

test("a damaged answer file is refused", () => {
  const good = file([{ a: 1 }]); assert.equal(parse(good).index.size, 1);
  assert.throws(() => parse(good.subarray(0, good.length - 1)), /length/);
  const bad = Buffer.from(good); bad[bad.length - 2] ^= 1; assert.throws(() => parse(bad), /checksum/);
});
test("only real push services can be called", () => {
  assert.ok(allowedPush("https://fcm.googleapis.com/fcm/send/x")); assert.ok(allowedPush("https://web.push.apple.com/x"));
  for (const u of ["http://fcm.googleapis.com/x", "https://169.254.169.254/", "https://localhost/", "https://fcm.googleapis.com.evil.com/", "https://a:b@fcm.googleapis.com/", "file:///etc/passwd", "", null]) assert.equal(allowedPush(u), false, String(u));
});
test("bad warnings are explained", () => {
  const ok = { trip: "7", stop: "100", told: T, push: "https://web.push.apple.com/x" };
  assert.equal(typeof readWatch(ok, now), "object");
  for (const x of [null, { ...ok, trip: "1;drop" }, { ...ok, told: now - 999 }, { ...ok, told: "soon" }, { ...ok, push: "https://evil.example/" }]) assert.equal(typeof readWatch(x, now), "string");
});
test("saving twice is one warning, and one phone is capped at 20", async () => {
  await reset(); await add(1); await add(1); assert.equal((await db.query("select 1 from watches")).rowCount, 1);
  for (let i = 0; i < 25; i++) await add(100 + i, T, "https://push/same");
  assert.equal((await db.query("select 1 from watches where push = 'https://push/same'")).rowCount, 20);
});
test("warn only when a bus moves forward enough, once per change", async () => {
  await reset(); await add(1);
  assert.equal(await plan(db, [{ trip: "7", stop: "100", t: T - 60 }], now), 0);
  assert.equal(await plan(db, [{ trip: "7", stop: "100", t: T + 600 }], now), 0, "late is not worth waking anyone");
  assert.equal(await plan(db, [{ trip: "7", stop: "100", t: T - 120 }], now), 1);
  assert.equal(await plan(db, [{ trip: "7", stop: "100", t: T - 120 }], now), 0);
  assert.equal(await plan(db, [{ trip: "7", stop: "100", t: T - 300 }], now), 1);
  assert.deepEqual((await queue()).map(r => r.t), [T - 120, T - 300]);
});
test("a cancelled bus warns once and ends the watch", async () => {
  await reset(); await add(1);
  assert.equal(await plan(db, [{ trip: "7", stop: "100", t: 0, cancelled: true }], now), 1);
  assert.equal((await queue())[0].kind, "cancelled"); assert.equal((await db.query("select 1 from watches")).rowCount, 0);
});
test("a loop route passing the stop twice does not cause a false alarm", async () => {
  await reset(); await add(1);
  assert.equal(await plan(db, [{ trip: "7", stop: "100", t: T - 1500 }, { trip: "7", stop: "100", t: T + 10 }], now), 0);
});
test("two planners at the same moment queue each warning once", async () => {
  await reset(); for (let i = 1; i <= 50; i++) await add(i);
  await Promise.all(Array.from({ length: 6 }, () => plan(db, [{ trip: "7", stop: "100", t: T - 200 }], now)));
  assert.equal((await queue()).length, 50);
});
test("the planner reads live buses and cancellations from the answer file", () => {
  const b = parse(file([{ group: 0, stops: { "100": [{ t: 5, trip: "7", live: 1 }, { t: 6, trip: "8", live: 0 }], "200": [{ t: 9, trip: "7", live: 1 }] } }], { cancelled: ["9"] }));
  assert.deepEqual(busesFor(b, [{ trip: "7", stop: "100" }, { trip: "8", stop: "100" }, { trip: "9", stop: "300" }]), [{ trip: "9", stop: "300", t: 0, cancelled: true }, { trip: "7", stop: "100", t: 5 }]);
});

test("when our collector stops, we use the other machine's answers, and go back to our own after", async () => {
  const t = Math.floor(Date.now() / 1000), path = join(mkdtempSync(join(tmpdir(), "wimi-")), "boards.bin"), g = (who: string) => [{ group: 0, who }];
  const peer = createServer((_, r) => r.end(file(g("other"), { builtAt: t }))).listen(0); await new Promise(r => peer.once("listening", r));
  const s = new Store(path, `http://127.0.0.1:${(peer.address() as any).port}`), who = () => JSON.parse(s.get("0")!.toString()).who;
  writeFileSync(path, file(g("own"), { builtAt: t - 10 })); await s.refresh(); assert.equal(who(), "own", "a few seconds behind is normal");
  writeFileSync(path, file(g("stuck"), { builtAt: t - 9 })); await s.refresh(); s.current!.builtAt = t - 60; await s.refresh(); assert.equal(who(), "other"); assert.equal(s.borrowed, true);
  writeFileSync(path, file(g("own again, newer"), { builtAt: t + 1 })); await s.refresh(); assert.equal(who(), "own again, newer"); assert.equal(s.borrowed, false);
  peer.close();
});
test("we find the database in charge even when the first address is dead", async () => {
  const two = open("postgres://postgres:local@127.0.0.1:1/postgres," + process.env.DATABASE_URL, 2);
  assert.equal((await two.query("select 1 as x")).rows[0].x, 1); await assert.rejects(two.query("select nonsense"), /nonsense/, "bad SQL is not mistaken for a dead database"); await two.end();
  const none = open("postgres://x@127.0.0.1:1/x,postgres://x@127.0.0.1:2/x", 1); await assert.rejects(none.query("select 1"), /no database in charge/); await none.end();
});
test("a warning another copy is sending right now is not recorded as too late", async () => {
  await reset();
  await db.query("insert into outbox (watch, push, kind, told_before, t, good_until, free_at) values ($1, 'http://127.0.0.1:9/a', 'earlier', 1, 1, now() - interval '1 second', now() + interval '60 seconds'), ($2, 'http://127.0.0.1:9/b', 'earlier', 1, 1, now() - interval '1 second', now() - interval '1 second')", [id(1), id(2)]);
  const w = spawn(process.execPath, ["notifier/worker.ts"], { env: { ...process.env, METRICS_PORT: "0" }, stdio: "ignore" });
  try {
    let states: any = {};
    for (let i = 0; i < 100 && states[id(2)] !== "too late"; i++) { await new Promise(r => setTimeout(r, 100)); states = Object.fromEntries((await db.query("select watch, state from outbox")).rows.map(r => [r.watch, r.state])); }
    assert.deepEqual(states, { [id(1)]: "due", [id(2)]: "too late" });
  } finally { w.kill(); }
});
