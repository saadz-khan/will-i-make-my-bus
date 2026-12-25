// Reads the real colours from the tokens file and fails if any pair is too faint to read.
import { readFileSync } from "node:fs";
const css = readFileSync(new URL("../web/src/design-tokens.css", import.meta.url), "utf8"), read = s => Object.fromEntries([...s.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map(m => [m[1], m[2]]));
const cut = css.indexOf("@media"), light = read(css.slice(0, cut)), dark = { ...light, ...read(css.slice(cut)) };
const lum = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
let bad = 0;
for (const [mode, t] of [["light", light], ["dark", dark]]) for (const [f, b, need] of [["ink", "paper", 4.5], ["ink", "card", 4.5], ["ink", "wait", 4.5], ["soft", "paper", 4.5], ["soft", "card", 4.5], ["soft", "wait", 4.5], ["go-ink", "go", 4.5], ["hurry-ink", "hurry", 4.5], ["late-ink", "late", 4.5], ["flag-ink", "flag", 4.5], ["edge", "card", 3], ["edge", "paper", 3]]) {
  const r = ratio(t[f], t[b]); if (r < need) bad++; console.log(`${r < need ? "FAIL" : "ok  "} ${mode} ${f} on ${b}: ${r.toFixed(2)} (needs ${need})`);
}
process.exit(bad ? 1 : 0);
