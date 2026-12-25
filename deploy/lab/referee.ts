// Decides which machine's database is in charge. Runs on a third machine, so losing either server leaves a clear answer.
// The rule that keeps warnings safe: the spare may only take over while every saved change is known to be on it.
// For real hosting, prefer a managed database or Patroni: this is the same idea, small enough to test completely.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import pg from "pg";

type State = { leader: string; safe: boolean; term: number }; // safe: the spare has everything
const env = process.env, FILE = env.STATE ?? "/state/referee.json", NAMES = ["a", "b"], url = (n: string) => env.DB!.replace("HOST", n);
const say = (event: string, x = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), event, ...x }));
let s: State; try { s = JSON.parse(readFileSync(FILE, "utf8")); } catch { s = { leader: "a", safe: false, term: 1 }; }
const keep = (n: Partial<State>, why: string) => { s = { ...s, ...n }; mkdirSync(FILE.replace(/\/[^/]*$/, ""), { recursive: true }); writeFileSync(FILE + ".new", JSON.stringify(s), { flush: true }); renameSync(FILE + ".new", FILE); say(why, s); }; // on disk before anyone acts on it
let up = 0, switches = 0;
createServer((q, r) => {
  if (q.url === "/leader") return r.end(s.leader + "\n");
  if (q.url === "/metrics") return r.end(`database_spare_ready ${+s.safe}\ndatabase_leader_up ${up}\ndatabase_switches_total ${switches}\ndatabase_leader{machine="${s.leader}"} 1\n`);
  r.statusCode = q.url === "/healthz" ? 200 : 404; r.end();
}).listen(7000);

async function ask(n: string, sql: string[]) {
  const c = new pg.Client({ connectionString: url(n), connectionTimeoutMillis: 1500, query_timeout: 2000 }); c.on("error", () => {});
  try { await c.connect(); let r; for (const q of sql) r = await c.query(q); return r!.rows[0]; } finally { void c.end().catch(() => {}); }
}
const wait = (on: boolean) => [`alter system set synchronous_standby_names = '${on ? "spare" : ""}'`, "select pg_reload_conf()"];
let badSince = 0, alone = 0, need: string | null = null;
for (;; await new Promise(r => setTimeout(r, 1000))) {
  const spare = NAMES.find(n => n !== s.leader)!;
  try {
    const p = await ask(s.leader, [`select pg_is_in_recovery() as spare, current_setting('synchronous_standby_names') <> '' as waits, pg_current_wal_flush_lsn()::text as at,
      (select flush_lsn::text from pg_stat_replication where application_name = 'spare' and state = 'streaming') as has,
      coalesce((select sync_state = 'sync' and ($$${need ?? "0/0"}$$)::pg_lsn <= flush_lsn from pg_stat_replication where application_name = 'spare'), false) as ready`]);
    if (p.spare) throw new Error("still a spare");
    badSince = 0; up = 1;
    if (p.has) {
      alone = 0;
      if (!p.waits) { await ask(s.leader, wait(true)); need = null; } // from now on a save counts only once both machines have it
      else if (!s.safe && !need) need = p.at;                          // everything up to here must arrive too
      else if (!s.safe && p.ready) { keep({ safe: true }, "spare ready"); need = null; }
    } else if (p.waits && ++alone >= 5) { // the spare is gone: carry on alone, but write that down FIRST
      if (s.safe) keep({ safe: false }, "spare lost, carrying on alone");
      need = null; await ask(s.leader, wait(false));
    }
  } catch (e) {
    up = 0; badSince ||= Date.now();
    if (!s.safe || Date.now() - badSince < 6000) continue;
    // Two witnesses: we cannot reach it, and neither can the spare.
    const w = await ask(spare, ["select pg_is_in_recovery() as spare, coalesce((select latest_end_time > now() - interval '5 s' from pg_stat_wal_receiver where status = 'streaming'), false) as hears"]).catch(() => null);
    if (!w?.spare) { say("leader down, spare does not answer either"); continue; }
    if (w.hears) { say("we cannot reach the leader, but the spare can: leave it alone"); continue; }
    switches++; keep({ leader: spare, safe: false, term: s.term + 1 }, "switching"); badSince = 0; need = null;
  }
}
