// One database in use, one spare on another machine. Finds whichever is in charge, and moves when that changes.
// Every statement we run is safe to repeat, so a statement cut off by a switch is simply tried once more.
import pg from "pg";

export type Db = Pick<pg.Pool, "query" | "connect" | "end">;
const LIMITS = { connectionTimeoutMillis: 1000, statement_timeout: 2000, query_timeout: 3000 }; // a commit can wait for the spare: give up on our side

/** Not "bad SQL", but "this database is gone, stopping or only a spare". */
const lost = (e: any) => /^(08|57P|25006|ECONN|EHOST|ENET|ENOTFOUND|ETIMEDOUT|EPIPE|EAI)/.test(e?.code ?? "") || /timeout|terminated|not queryable|Connection|in charge/i.test(e?.message ?? "");

export function open(urls: string, max: number): Db {
  const pools = urls.split(",").map(u => { const p = new pg.Pool({ connectionString: u, max, ...LIMITS }); p.on("error", () => {}); return p; }); // a dropped idle connection must not end the process
  if (pools.length === 1) return pools[0];
  let now: pg.Pool | null = null, looking: Promise<pg.Pool> | null = null;
  /** The database in charge is the one that accepts writes. After a switch the old one may still think it does: the higher history number wins. */
  const find = () => looking ??= (async () => {
    const seen = await Promise.all(pools.map(async p => {
      try { return { p, t: (await p.query("select case when pg_is_in_recovery() then -1 else ('x' || left(pg_walfile_name(pg_current_wal_lsn()), 8))::bit(32)::int end as t")).rows[0].t as number }; } catch { return { p, t: -1 }; }
    }));
    const best = seen.sort((a, b) => b.t - a.t)[0];
    if (best.t < 0) throw new Error("no database in charge");
    return now = best.p;
  })().finally(() => { looking = null; });
  async function attempt<T>(use: (p: pg.Pool) => Promise<T>): Promise<T> {
    try { return await use(now ?? await find()); } catch (e) {
      if (!lost(e)) throw e;
      now = null;
      return use(await find());
    }
  }
  return {
    query: (...a: any[]) => attempt(p => (p.query as any)(...a)) as any,
    connect: (() => attempt(p => p.connect())) as any,
    end: async () => { await Promise.all(pools.map(p => p.end())); },
  };
}
