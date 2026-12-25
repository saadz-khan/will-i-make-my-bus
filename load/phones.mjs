// A phone on bad connections, against the pretend hosting. Needs scripts/lab.sh up.   usage: phones.mjs [picture folder]
import { chromium } from "playwright-core"; import { execFileSync } from "node:child_process";
const lab = (...a) => execFileSync(new URL("../scripts/lab.sh", import.meta.url).pathname, a, { stdio: "ignore" }), signal = s => lab("signal", s), sleep = ms => new Promise(r => setTimeout(r, ms)), shots = process.argv[2];
const URL_ = "https://localhost:8444/", b = await chromium.launch({ args: ["--ignore-certificate-errors"] }), sec = t => ((Date.now() - t) / 1000).toFixed(1) + " s", rows = [];
const phone = async (more = {}) => { const c = await b.newContext({ ...more, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, ignoreHTTPSErrors: true }), p = await c.newPage(); p.setDefaultTimeout(90000); p.errors = []; p.on("pageerror", e => p.errors.push(String(e))); return [p, c]; };
const pick = async (p, field, text) => { await p.locator(".field", { hasText: new RegExp("^" + field) }).first().click(); await p.getByLabel("Stop, station or corner").fill(text); await p.keyboard.press("Enter"); };
const by = min => new Date(Date.now() - 21600000 + min * 60000).toISOString().slice(11, 16), age = p => p.locator(".age").innerText();
async function visit(p) { const t = Date.now(); await p.goto(URL_, { waitUntil: "commit" }); await p.locator(".field:not([disabled])").first().waitFor(); return sec(t); }
async function trip(p) { await pick(p, "From", "brentwood"); await pick(p, "To", "chinook ctrain"); await p.getByLabel("Be there by").fill(by(75)); const t = Date.now(); await p.locator(".answer .big").waitFor(); return sec(t); }
const say = (what, x) => { rows.push([what, x]); console.log(what.padEnd(62), x); };

for (const s of ["good", "busy", "weak"]) {
  signal(s); const [p, c] = await phone(), first = await visit(p), ans = await trip(p); await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 90000 }).catch(() => {});
  await sleep(s === "weak" ? 60000 : 30000); /* the rest of the first visit finishes */ const t = Date.now(); await p.reload({ waitUntil: "commit" }); await p.locator(".answer .big").waitFor(); const again = sec(t);
  say(`${s} signal: first visit ready / answer after choosing / next visit`, `${first} / ${ans} / ${again}${p.errors.length ? "  ERRORS " + p.errors : ""}`); await c.close();
}
{ signal("good"); const [p, c] = await phone(); await visit(p); await trip(p); await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await p.locator(".answer .big").waitFor(); await sleep(6000);
  const before = await p.locator(".answer .big").innerText(); signal("none"); let t = Date.now(); await p.getByText(/You're offline or we are/).waitFor(); say("into a tunnel: page says it is offline after", sec(t)); say("   and still shows", `"${await p.locator(".answer .big").innerText()}" (before: "${before}"), "${await age(p)}"`);
  if (shots) await p.screenshot({ path: shots + "/tunnel.png" });
  t = Date.now(); await p.reload({ waitUntil: "commit" }); await p.locator(".answer .big").waitFor(); say("page opened again inside the tunnel, answer after", sec(t));
  signal("good"); t = Date.now(); await p.getByText(/City data from/).waitFor(); say("out of the tunnel: live times again after", sec(t));
  await sleep(1000); execFileSync("docker", ["restart", "-t", "0", "wimilab-cell-relay-1"]); t = Date.now(); await sleep(26000); say("Wi-Fi to mobile switch (every connection dropped), 26 s later", await age(p)); say("errors on the page during all this", p.errors.length ? p.errors.join() : "none"); await c.close(); }
{ signal("none"); const [p, c] = await phone(); const t = Date.now(); let r = "opened"; await p.goto(URL_, { timeout: 20000 }).catch(() => { r = "browser's own offline page: we have never been on this phone"; }); say("very first visit with bars but no internet", r); signal("good"); await c.close(); }
{ signal("good"); const [p, c] = await phone({ serviceWorkers: "block" }); await p.route("**/v1/calgary/network", r => r.abort()); await p.goto(URL_); await p.getByText("We can't reach our server").waitFor(); await p.unroute("**/v1/calgary/network"); await p.getByRole("button", { name: "Try again" }).click(); await p.locator(".field:not([disabled])").first().waitFor(); say("stops fail to load, then Try again", "works"); await c.close(); }
await b.close();
