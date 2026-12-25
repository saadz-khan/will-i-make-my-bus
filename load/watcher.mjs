// One real browser left open on a trip. Every 5 seconds: is there an answer on the screen, how old is it, any errors?   usage: watcher.mjs SECONDS
import { chromium } from "playwright-core";
const b = await chromium.launch({ args: ["--ignore-certificate-errors"] }), c = await b.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true }), p = await c.newPage(), errors = []; p.on("pageerror", e => errors.push(String(e)));
const by = () => new Date(Date.now() - 21600000 + 80 * 60000).toISOString().slice(11, 16), end = Date.now() + 1000 * process.argv[2], pick = async (f, t) => { await p.locator(".field", { hasText: new RegExp("^" + f) }).first().click(); await p.getByLabel("Stop, station or corner").fill(t); await p.keyboard.press("Enter"); };
await p.goto("https://localhost:8443/"); await p.locator(".field:not([disabled])").first().waitFor(); await pick("From", "brentwood ctrain"); await pick("To", "chinook ctrain"); await p.getByLabel("Be there by").fill(by()); let set = Date.now();
while (Date.now() < end) {
  await new Promise(r => setTimeout(r, 5000)); if (Date.now() - set > 900000) { set = Date.now(); await p.getByLabel("Be there by").fill(by()); }
  const s = await p.evaluate(() => ({ big: document.querySelector(".answer .big")?.textContent ?? null, head: document.querySelector(".answer h2")?.textContent, age: document.querySelector(".age")?.textContent ?? "", mb: Math.round(performance.memory.usedJSHeapSize / 1e6) }));
  console.log(JSON.stringify({ t: Math.floor(Date.now() / 1000), ...s, errors: errors.length }));
}
await b.close();
