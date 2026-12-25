// Runs each numbered SQL file once, in order. Safe if two copies start together.
import { readdirSync, readFileSync } from "node:fs";
import { open, type Db } from "../ops/db.ts";
const dir = new URL("./migrations/", import.meta.url);

export async function migrate(db: Db): Promise<string[]> {
  const c = await db.connect(), ran: string[] = [];
  try {
    await c.query("begin");
    await c.query("select pg_advisory_xact_lock(7270)");
    await c.query("create table if not exists migrations (name text primary key, ran_at timestamptz not null default now())");
    const done = new Set((await c.query("select name from migrations")).rows.map(r => r.name));
    for (const f of readdirSync(dir).filter(f => f.endsWith(".sql")).sort()) if (!done.has(f)) {
      await c.query(readFileSync(new URL(f, dir), "utf8"));
      await c.query("insert into migrations (name) values ($1)", [f]);
      ran.push(f);
    }
    await c.query("commit"); // all or nothing
    return ran;
  } catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
}
if (import.meta.main) {
  const db = open(process.env.DATABASE_URL!, 1);
  console.log(JSON.stringify({ event: "migrated", ran: await migrate(db) }));
  await db.end();
}
