// Plan one mass change and report. usage: warn.mjs WATCHES MINUTES_LEFT
import pg from "pg"; import { plan } from "../notifier/plan.ts";
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL }), N = +process.argv[2], left = +process.argv[3] * 60, now = Math.floor(Date.now() / 1000);
await db.query("truncate watches, outbox");
await db.query(`insert into watches select gen_random_uuid(), (70000000 + i % 1500)::text, (1000 + i % 6000)::text, $2::bigint, 'http://push/' || i from generate_series(1, $1::int) i`, [N, now + left + 180]);
const buses = (await db.query("select distinct trip, stop from watches")).rows.map(b => ({ ...b, t: now + left }));
let t = performance.now(); const [a, b] = await Promise.all([plan(db, buses, now), plan(db, buses, now)]);
console.log(JSON.stringify({ watches: N, buses: buses.length, queued: a, second_planner_same_moment: b, plan_ms: Math.round(performance.now() - t), planned_at: Date.now() }));
t = performance.now(); console.log(JSON.stringify({ replanned_same_snapshot: await plan(db, buses, now), ms: Math.round(performance.now() - t) })); await db.end();
