import { chromium } from "playwright-core"; import { readFileSync } from "node:fs";
const b = await chromium.launch(), svg = readFileSync("web/public/icon.svg", "utf8");
for (const n of [192, 512]) { const p = await b.newPage({ viewport: { width: n, height: n } }); await p.setContent(`<style>body{margin:0}svg{display:block;width:${n}px}</style>${svg}`); await p.screenshot({ path: `web/public/icon-${n}.png` }); }
await b.close();
