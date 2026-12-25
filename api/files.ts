// Small files the collector or the nightly job replaces: checked every few seconds, swapped in whole.
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";

export class JsonFile {
  body: Buffer | null = null; tag = ""; until: number | null = null; // last day covered, if the file says
  private seen = ""; private paths: (string | URL)[];
  /** Best first: today's own file, last night's, the one that ships with the code. */
  constructor(...paths: (string | URL)[]) { this.paths = paths; }
  async refresh() {
    for (const path of this.paths) try {
      const s = await stat(path), mark = `${path}:${s.ino}:${s.mtimeMs}:${s.size}`;
      if (mark === this.seen) return;
      const b = await readFile(path);
      JSON.parse(b.toString()); // a broken file never replaces a good one
      const end = /"until":"(\d{4}-\d\d-\d\d)"/.exec(b.toString("latin1", 0, 400));
      this.until = end ? Date.parse(end[1]) / 1000 : null;
      this.seen = mark; this.body = b; this.tag = `"${createHash("sha256").update(b).digest("hex").slice(0, 12)}"`;
      return;
    } catch { if (this.body) return; } // keep the last good copy; on a first start, try the next best
  }
}
