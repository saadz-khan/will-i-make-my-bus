// Records the real page against the two pretend servers: first a trip, then the same trip while a server loses power under load.
// Needs scripts/lab.sh up.   usage: node docs/demo/record.mjs OUT_FOLDER      then docs/demo/make.mjs turns it into the GIFs
import { chromium } from "playwright-core"; import { execFileSync, spawn } from "node:child_process"; import { mkdirSync, writeFileSync } from "node:fs"; import { homedir } from "node:os";
import { placesOf, search } from "../../web/src/data.ts"; import { near, pairs } from "../../shared/plan.ts";
const out = process.argv[2], data = process.env.DATA ?? homedir() + "/Developer/willimakeit-data", root = new URL("../..", import.meta.url).pathname; mkdirSync(out, { recursive: true });
const URL_ = "https://localhost:8443/", sleep = ms => new Promise(r => setTimeout(r, ms)), lab = (...a) => execFileSync(root + "scripts/lab.sh", a, { stdio: "ignore" });
const b = await chromium.launch({ args: ["--ignore-certificate-errors"] }), c = await b.newContext({ viewport: { width: 390, height: 810 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, ignoreHTTPSErrors: true }), p = await c.newPage(); p.setDefaultTimeout(8000);
const by = min => new Date(Date.now() - 21600000 + min * 60000).toISOString().slice(11, 16), steps = [];
let n = 0; const snap = async (what, tap) => { const f = `app-${String(n++).padStart(2, "0")}.png`, r = tap && await tap.boundingBox(); await p.screenshot({ path: `${out}/${f}` }); steps.push({ f, what, tap: r ? [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)] : null }); };
const field = name => p.locator(".field", { hasText: new RegExp("^" + name) }).first(), box = p.getByLabel("Stop, station or corner"), rest = () => p.evaluate(() => document.activeElement?.blur());
const pick = async (f, text) => { await field(f).click(); await box.fill(text); await p.keyboard.press("Enter"); };

// find a real trip on a bus the city is tracking right now
await p.goto(URL_); await p.locator(".field:not([disabled])").first().waitFor();
const net = await (await c.request.get(URL_ + "v1/calgary/network")).json(), all = placesOf(net), goal = process.env.TO ?? "city hall", end = search(net, all, goal)[0], foot = x => near(net, x.lat, x.lon, 900, 40);
const places = all.filter(x => !x.train && !/[^\w ]/.test(x.label) && x.label.length < 26 && Math.hypot((x.lat - end.lat) * 111, (x.lon - end.lon) * 70) > 5 && pairs(net, foot(x), foot(end), 4).length); console.log("to", end.label, "| places with a direct bus:", places.length);
let from, min;
for (let i = 0; i < 80 && !from; i++) {
  const x = places[Math.floor(Math.random() * places.length)]; await pick("From", x.label); await pick("To", goal); await p.getByLabel("Be there by").fill(by(65));
  await p.locator(".answer .big, .answer h2").first().waitFor(); await sleep(500);
  const t = await p.locator("main").innerText(); if (process.env.SAY) console.log(x.label, "|", t.replace(/\s+/g, " ").slice(90, 420)); if (await p.locator(".answer.go").count() && /In (1\d|2\d) min/.test(t) && !await p.locator(".flag").count() && !/Change at/.test(t) && !/CTrain/.test(await p.locator(".steps").innerText())) from = x.label;
}
if (!from) throw new Error("no live bus trip found"); console.log("trip:", from, "->", goal);
await p.evaluate(() => { localStorage.clear(); }); await p.reload(); await p.locator(".field:not([disabled])").first().waitFor(); await sleep(600);

await snap("open", field("From")); await field("From").click(); await sleep(200); const w = from.split(" "), word = from.slice(0, Math.max(6, w[0].length + 3));
for (let i = 2; i <= word.length; i += 2) { await box.fill(word.slice(0, i)); await sleep(120); await snap("type"); }
await box.fill(from); await sleep(150); await p.keyboard.press("Enter"); await sleep(200); await rest(); await snap("from", field("To"));
await field("To").click(); for (const s of [goal.slice(0, 2), goal.slice(0, 5), goal]) { await box.fill(s); await sleep(120); await snap("type"); } await p.keyboard.press("Enter"); await p.getByLabel("Be there by").fill(by(65)); await p.locator(".answer.go").waitFor(); await sleep(800); await rest(); await snap("go");
await p.evaluate(() => scrollTo(0, 330)); await sleep(200); await snap("dots"); await p.evaluate(() => scrollTo(0, 0));
for (let m = 64; m > 15; m--) { await p.getByLabel("Be there by").fill(by(m)); await sleep(250); if (await p.locator(".answer.hurry").count() && +/(\d+) in 20 chance/.exec(await p.locator(".odds").innerText())[1] < 16) { min = m; break; } }
await rest(); if (min) await snap("hurry"); await p.getByLabel("Be there by").fill(by(65)); await p.locator(".answer.go").waitFor(); await sleep(300); await rest();
const leave = p.getByRole("button", { name: "I'm leaving now" }); if (await leave.count()) { await snap("leaving", leave); await leave.click(); await p.getByText(/is due$/).waitFor(); await sleep(700); await snap("follow"); await p.getByRole("button", { name: "End this trip" }).click(); await sleep(300); }

// the same phone while a server loses power under load
const RATE = 20000, SECONDS = 60, OFF = 20, ON = 40, marks = [];
const gun = spawn("docker", ["run", "--rm", "--network", "wimilab_lab", "--ip", "10.77.0.31", "-v", `${root}load:/l:ro`, "-v", `${data}:/data:ro`, "node:24-alpine", "node", "/l/gun.mjs", JSON.stringify({ host: "cdn", port: 8080, rate: RATE, seconds: SECONDS, conns: 512, workers: 4, each: true })]);
let text = ""; gun.stdout.on("data", d => text += d); await sleep(1400); const t0 = Date.now(), at = s => sleep(Math.max(0, t0 + s * 1000 - Date.now()));
const who = execFileSync(root + "scripts/lab.sh", ["who"], { encoding: "utf8" }).match(/machine="(.)"/)[1], ages = [];
const breaker = (async () => { await at(OFF); lab("off", who); marks.push({ s: (Date.now() - t0) / 1000, what: "off", who }); await at(ON); lab("on", who); marks.push({ s: (Date.now() - t0) / 1000, what: "on", who }); })();
for (let s = 0; s < SECONDS; s += 2) { await at(s); await p.screenshot({ path: `${out}/load-${String(s).padStart(2, "0")}.png` }); ages.push(await p.locator(".age").first().innerText().catch(() => "")); }
await breaker; await new Promise(r => gun.on("close", r));
writeFileSync(out + "/record.json", JSON.stringify({ when: new Date().toISOString(), from, to: goal, steps, load: { rate: RATE, marks, ages, ...JSON.parse(text) } }, null, 1)); await b.close(); console.log(text.slice(0, 260), marks);
