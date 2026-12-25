// How long the sums take on a phone six times slower than this computer.   usage: slowphone.mjs [address]
import { chromium } from "playwright-core";
const b = await chromium.launch({ args: ["--ignore-certificate-errors"] }), c = await b.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true, serviceWorkers: "block" }), p = await c.newPage(), s = await c.newCDPSession(p);
await s.send("Emulation.setCPUThrottlingRate", { rate: 6 }); await p.addInitScript(() => { window.long = []; new PerformanceObserver(l => l.getEntries().forEach(e => window.long.push(Math.round(e.duration)))).observe({ type: "longtask", buffered: true }); });
await p.goto(process.argv[2] ?? "https://localhost:8443/"); const by = m => new Date(Date.now() - 21600000 + m * 60000).toISOString().slice(11, 16);
const pick = async (f, t) => { await p.locator(".field", { hasText: new RegExp("^" + f) }).first().click(); await p.getByLabel("Stop, station or corner").fill(t); await p.keyboard.press("Enter"); };
await p.locator(".field:not([disabled])").first().waitFor(); console.log("opening: longest freezes ms", (await p.evaluate(() => window.long.splice(0))).sort((a, b) => b - a).slice(0, 4).join(", "));
for (const [n, from, to] of [["one train", "brentwood ctrain", "chinook ctrain"], ["with changes", "14 st 16 av", "chinook ctrain"], ["with changes", "saddletowne", "university"]]) {
  await pick("From", from); await pick("To", to); await p.getByLabel("Be there by").fill(by(90)); await p.locator(".answer h2").waitFor(); await p.waitForTimeout(2500); await p.evaluate(() => window.long.splice(0)); await p.waitForTimeout(16000);
  const l = await p.evaluate(() => window.long.splice(0)); console.log(`${n} (${from} to ${to}): "${(await p.locator(".answer h2").innerText())}", ${l.length} freezes over 50 ms in 16 s, longest ${Math.max(0, ...l)} ms`); }
await b.close();
