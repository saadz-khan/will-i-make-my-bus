// Draws the README pictures, light and dark, and the share image.   usage: node docs/brand/make.mjs
import { chromium } from "playwright-core";
const dir = new URL(".", import.meta.url), b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1.5 });
await p.goto(new URL("pictures.html", dir).href);
for (const theme of ["light", "dark"]) {
  await p.evaluate(t => { document.documentElement.className = t; return Promise.all([...document.images].map(x => x.decode())); }, theme);
  for (const id of ["banner", "design", "traffic"]) await p.locator("#" + id).screenshot({ path: new URL(`${id}-${theme}.png`, dir).pathname, omitBackground: true });
}
await p.evaluate(() => { document.documentElement.className = "light"; }); await p.locator("#share").screenshot({ path: new URL("share.png", dir).pathname, scale: "css" }); await b.close();
