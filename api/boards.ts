// Holds the current answers in memory. The file is swapped in whole or not at all.
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";

export type Boards = { asOf: number; builtAt: number; version: string; cancelled: string[]; showing: number | null; index: Map<string, [number, number]>; body: Buffer };

export function parse(file: Buffer): Boards {
  const nl = file.indexOf(10);
  if (nl < 0) throw new Error("no header");
  const head = JSON.parse(file.toString("utf8", 0, nl));
  const body = file.subarray(nl + 1);
  if (head.v !== 1) throw new Error("unknown version");
  if (body.length !== head.bytes) throw new Error("wrong length");
  const sum = createHash("sha256").update(body).digest("hex");
  if (sum !== head.sha256) throw new Error("wrong checksum");
  return { asOf: head.asOf, builtAt: head.builtAt, cancelled: head.cancelled ?? [], showing: head.showing ?? null, version: sum.slice(0, 12), index: new Map(Object.entries(head.index)) as any, body };
}

const BEHIND = 45; // seconds. The collector writes at least every 40
export class Store {
  current: Boards | null = null;
  rejected = 0;
  private seen = "";
  private path: string;
  private peer?: string;
  file: Buffer | null = null; borrowed = false;
  constructor(path: string, peer?: string) { this.path = path; this.peer = peer; }

  async refresh(): Promise<boolean> {
    const own = await this.own();
    if (own) this.borrowed = false;
    return own || this.borrow();
  }
  /** Our collector is behind: use the other machine's answers if they are newer. Riders see fresh times while we fix it. */
  private async borrow(): Promise<boolean> {
    if (!this.peer || (this.current && Date.now() / 1000 - this.current.builtAt < (this.borrowed ? 8 : BEHIND))) return false;
    try {
      const r = await fetch(this.peer, { signal: AbortSignal.timeout(2000), headers: this.current ? { "if-none-match": `"${this.current.version}"` } : {} });
      if (r.status !== 200) return false;
      const file = Buffer.from(await r.arrayBuffer()), b = parse(file);
      if (this.current && b.builtAt <= this.current.builtAt) return false;
      this.current = b; this.file = file; this.borrowed = true;
      return true;
    } catch { return false; } // both behind: keep what we have
  }
  private async own(): Promise<boolean> {
    let mark: string;
    try {
      const s = await stat(this.path);
      mark = `${s.ino}:${s.mtimeMs}:${s.size}`;
    } catch { return false; } // keep the last good answers
    if (mark === this.seen) return false;
    this.seen = mark;
    try {
      const file = await readFile(this.path), b = parse(file);
      if (this.borrowed && b.builtAt < this.current!.builtAt) return false; // ours is still behind what we borrowed
      this.current = b; this.file = file;
      return true;
    } catch (e) {
      this.rejected++;
      console.error(JSON.stringify({ event: "boards rejected", why: String(e) }));
      return false;
    }
  }

  get(group: string): Buffer | null {
    const b = this.current, at = b?.index.get(group);
    return b && at ? b.body.subarray(at[0], at[0] + at[1]) : null;
  }
}
