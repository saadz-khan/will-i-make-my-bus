// A rider's phone against the real API, replaying a real morning (24 December 2026, 9:23). No internet needed.
// Run: npm run build && npm run e2e     SHOTS=folder saves pictures.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { after, before, test } from "node:test";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { parse } from "../api/boards.ts";
import { changes, near, pairs } from "../shared/plan.ts";
import { placesOf, search, type Place } from "../web/src/data.ts";
import { message } from "../web/src/sw.ts";

const at = (p: string) => new URL(p, import.meta.url).pathname, FIX = at("fixtures/"), DIST = at("../web/dist"), dir = mkdtempSync(join(tmpdir(), "wimi-"));
const first = parse(readFileSync(FIX + "boards.bin")), T = first.builtAt + 3, API = 18081, shots = process.env.SHOTS;
const axe = readFileSync(at("../node_modules/axe-core/axe.min.js"), "utf8"), TYPES: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
let api: ChildProcess, web: Server, browser: Browser, up = true, asked: string[] = [], watches: { method: string; body: any }[] = [], shift = 0;
const boards = (from: string) => copyFileSync(FIX + from, join(dir, "boards.bin"));
function timetableOnly() { // what the collector writes when the city goes quiet
  const parts: Buffer[] = [], index: Record<string, [number, number]> = {}; let off = 0;
  for (const [k, [a, n]] of first.index) { const g = JSON.parse(first.body.toString("utf8", a, a + n)); g.asOf = 0; for (const s in g.stops) for (const x of g.stops[s]) x.live = 0; const b = Buffer.from(JSON.stringify(g)); index[k] = [off, b.length]; off += b.length; parts.push(b); }
  const body = Buffer.concat(parts);
  writeFileSync(join(dir, "boards.bin"), Buffer.concat([Buffer.from(JSON.stringify({ v: 1, asOf: 0, builtAt: first.builtAt, bytes: off, sha256: createHash("sha256").update(body).digest("hex"), index }) + "\n"), body]));
}
before(async () => {
  assert.ok(existsSync(DIST), "run npm run build first");
  for (const f of readdirSync(FIX)) if (/^(day-|network)/.test(f)) copyFileSync(FIX + f, join(dir, f));
  boards("boards.bin");
  api = spawn(process.execPath, [at("../api/server.ts")], { env: { PATH: process.env.PATH, PORT: String(API), BOARDS: join(dir, "boards.bin"), LEARNED: FIX }, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise(r => api.stdout!.once("data", r));
  const started = Date.now();
  web = createServer((q, s) => {
    const u = q.url!;
    if (!up) return void q.socket.destroy();
    s.setHeader("date", new Date((T + shift) * 1000 + Date.now() - started).toUTCString());
    if (u.startsWith("/v1/")) {
      asked.push(q.method + " " + u);
      if (u.endsWith("/push-key")) return s.end(JSON.stringify({ key: "BNc" + "A".repeat(84) }));
      if (u.includes("/watches/")) { let b = ""; q.on("data", d => b += d); q.on("end", () => { watches.push({ method: q.method!, body: b && JSON.parse(b) }); s.end("{}"); }); return; }
      const p = request({ port: API, path: u, headers: { connection: "close" } }, r => { const h = { ...r.headers }; delete h.date; s.writeHead(r.statusCode!, h); r.pipe(s); });
      p.on("error", () => { s.statusCode = 502; s.end(); }); return void p.end();
    }
    const f = join(DIST, u === "/" ? "index.html" : u.split("?")[0]);
    if (!existsSync(f)) { s.statusCode = 404; return s.end(); }
    s.setHeader("content-type", TYPES[extname(f)] ?? "application/octet-stream"); s.end(readFileSync(f));
  }).listen(18080);
  browser = await chromium.launch();
  if (shots) mkdirSync(shots, { recursive: true });
});
after(async () => { await browser?.close(); web?.close(); web?.closeAllConnections(); api?.kill("SIGKILL"); });

async function phone(o: { dark?: boolean; width?: number; height?: number; wrongBy?: number; sw?: boolean; push?: boolean } = {}): Promise<[Page, BrowserContext, string[]]> {
  up = true; asked = []; watches = []; shift = 0;
  const c = await browser.newContext({ viewport: { width: o.width ?? 390, height: o.height ?? 844 }, deviceScaleFactor: 2, colorScheme: o.dark ? "dark" : "light", hasTouch: true, serviceWorkers: o.sw ? "allow" : "block", permissions: o.push ? ["notifications"] : [], timezoneId: "Asia/Tokyo" }); // the phone's own time zone must not matter
  const p = await c.newPage(), errors: string[] = [];
  p.on("pageerror", e => errors.push(String(e))); p.on("console", m => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await p.clock.install({ time: (T + (o.wrongBy ?? 0)) * 1000 });
  if (o.push) await p.addInitScript(() => {
    Object.defineProperty(Notification, "requestPermission", { value: async () => "granted" });
    PushManager.prototype.getSubscription = async () => null; PushManager.prototype.subscribe = async () => ({ endpoint: "https://web.push.apple.com/test" }) as any;
  });
  p.setDefaultTimeout(6000);
  await p.goto("http://localhost:18080/");
  return [p, c, errors];
}
async function choose(p: Page, field: "From" | "To", text: string) { await p.locator(".field", { hasText: new RegExp("^" + field) }).first().click(); await p.getByLabel("Stop, station or corner").fill(text); await p.keyboard.press("Enter"); }
async function trip(p: Page, from: string, to: string, by: string) { await p.getByText("When should I leave?").waitFor(); await choose(p, "From", from); await choose(p, "To", to); await p.getByLabel("Be there by").fill(by); }
const big = (p: Page) => p.locator(".answer .big").innerText();
const min = (s: string) => { const m = /(\d+):(\d+) (am|pm)/.exec(s)!; return (+m[1] % 12 + (m[3] === "pm" ? 12 : 0)) * 60 + +m[2]; };
const later = async (p: Page, seconds: number) => { shift += seconds; await p.clock.runFor(seconds * 1000); }; // time passes for the phone and the server
const snap = async (p: Page, name: string) => { if (shots) await p.evaluate(() => document.querySelector<HTMLElement>("input[type=time]:focus, button:focus")?.blur()), await p.screenshot({ path: join(shots, name + ".png"), fullPage: true }); };
async function clean(p: Page, where: string) {
  await p.evaluate(axe);
  const r = await p.evaluate(() => (window as any).axe.run(document, { resultTypes: ["violations"] }));
  assert.deepEqual(r.violations.map((v: any) => `${v.id}: ${v.nodes[0].html}`), [], where);
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(wide <= 0, `${where}: ${wide}px too wide`);
  const wider = await p.evaluate(() => { const b = document.body, was = b.style.fontFamily; b.style.fontFamily = 'Verdana, "DejaVu Sans"'; const x = document.documentElement.scrollWidth - innerWidth; b.style.fontFamily = was; return x; }); // Linux and some Androids have wider letters than a Mac
  assert.ok(wider <= 0, `${where}: ${wider}px too wide with wide letters`);
  const small = await p.evaluate(() => [...document.querySelectorAll("button, input, select, .row")].filter(e => { const b = (e.closest("label.field") ?? e).getBoundingClientRect(); return b.width > 0 && (b.height < 44 || b.width < 44); }).map(e => e.outerHTML.slice(0, 80)));
  assert.deepEqual(small, [], `${where}: too small to tap`);
  const tall = await p.evaluate(() => Math.max(0, ...[...document.querySelectorAll('.field')].map(e => e.getBoundingClientRect().height))); assert.ok(tall <= 80, `${where}: a field is ${tall}px tall`);
  const cut = await p.evaluate(() => [...document.querySelectorAll(".field small, .when select, .big, .odds, .steps b")].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)); assert.deepEqual(cut, [], `${where}: text cut off`);
}

test("a first-time rider gets an answer they can act on", async () => {
  const [p, c, errors] = await phone();
  await p.getByText("When should I leave?").waitFor(); await clean(p, "first visit"); await snap(p, "1-first");
  await p.locator(".field", { hasText: "From" }).first().click(); await p.getByLabel("Stop, station or corner").fill("brent"); await clean(p, "search"); await snap(p, "2-search"); await p.keyboard.press("Enter");
  await choose(p, "To", "chinook"); await p.getByLabel("Be there by").fill("10:35");
  await p.getByText("Leave by", { exact: true }).first().waitFor();
  const leave = min(await big(p)); assert.ok(leave > 9 * 60 + 22 && leave < 10 * 60 + 10, "leave at a sensible time: " + leave);
  assert.match(await p.locator(".odds").innerText(), /^In \d+ min\. (19|20) in 20 chance you're there by 10:35 am/);
  await clean(p, "answer"); await snap(p, "3-go");
  assert.deepEqual(errors, []); await c.close();
});
test("being less strict lets you leave later, and needing time to get ready means earlier", async () => {
  const [p, c] = await phone(); await trip(p, "brentwood", "chinook", "10:35"); await p.locator(".answer.go").waitFor();
  const strict = min(await big(p));
  await p.getByLabel("How sure").selectOption("0.8"); const loose = min(await big(p)); assert.ok(loose >= strict, `${loose} >= ${strict}`);
  await p.getByLabel("How sure").selectOption("0.95"); await p.getByLabel("Get ready").selectOption("10"); assert.equal(min(await big(p)), strict - 8);
  await c.close();
});
test("tight, impossible and unreachable trips each say what to do", async () => {
  const [p, c] = await phone(); await trip(p, "brentwood", "chinook", "10:35"); await p.locator(".answer.go").waitFor();
  let hurry = "";
  for (let m = 55; m < 95 && !hurry; m++) { const t = `${String(9 + Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; await p.getByLabel("Be there by").fill(t); await p.locator(".answer", { hasText: `${t.replace(/^0/, "")} am` }).first().waitFor(); if (await p.locator(".answer.hurry").count()) hurry = t; }
  assert.ok(hurry, "some deadline is tight"); await clean(p, "hurry"); await snap(p, "4-hurry"); assert.ok(+/(\d+) in 20/.exec(await p.locator(".odds").innerText())![1] >= 9, "never tell anyone to rush for a long shot"); assert.match(await p.locator(".odds").innerText(), /Tell them \d+:\d\d am to be safe/); assert.ok(min(/Tell them (.*) to be safe/.exec(await p.locator(".odds").innerText())![1]) > min(hurry.replace(/^0/, "") + " am"), "the safe time is later than the one you asked for");
  await p.getByLabel("Be there by").fill("09:40"); await p.locator(".answer.late").waitFor(); await clean(p, "late"); await snap(p, "5-late"); assert.ok(min(await big(p)) > 9 * 60 + 40);
  const net = JSON.parse(readFileSync(FIX + "network.json", "utf8")), all = placesOf(net), b = all.find(x => x.label.startsWith("Brentwood CTrain"))!, foot = (x: Place) => near(net, x.lat, x.lon, 900, 40);
  const apart = all.find(x => !x.train && !/[^\w ]/.test(x.label) && !pairs(net, foot(b), foot(x), 6).length && !changes(net, foot(b), foot(x)).length && search(net, all, x.label)[0].label === x.label)!;
  await choose(p, "To", apart.label); await p.getByText("This trip needs two changes").waitFor(); await clean(p, "no bus"); await c.close();
});
test("a trip with one change shows both buses, and the chance covers the change", async () => {
  const net = JSON.parse(readFileSync(FIX + "network.json", "utf8")), all = placesOf(net), b = all.find(x => x.label.startsWith("Chinook CTrain"))!, foot = (x: Place) => near(net, x.lat, x.lon, 900, 40);
  const far = all.filter(x => !x.train && !/[^\w ]/.test(x.label) && !pairs(net, foot(x), foot(b), 6).length && changes(net, foot(x), foot(b)).length && search(net, all, x.label)[0].label === x.label);
  const [p, c, errors] = await phone(); await trip(p, far[0].label, "chinook", "11:15"); let shown = false;
  for (const x of far.slice(0, 25)) { await choose(p, "From", x.label); await p.locator(".answer .big, .answer h2", { hasText: /\d|No bus/ }).first().waitFor(); if (await p.locator(".answer.go").count() && await p.locator(".steps").getByText(/^Change at/).count()) { shown = true; break; } }
  assert.ok(shown, "some corner has a sure trip with a change"); await p.getByText("your first bus").waitFor(); await clean(p, "change"); await snap(p, "11-change"); assert.deepEqual(errors, []); await c.close();
});
test("after you leave, it follows your bus instead of planning from your door", async () => {
  const [p, c, errors] = await phone(); await trip(p, "brentwood", "chinook", "10:35"); await p.locator(".answer.go").waitFor(); const leave = min(await big(p)), now = 9 * 60 + 23;
  await later(p, Math.max(0, leave - now) * 60); const bus = p.locator(".steps li", { hasText: "Expected" }).first(), due = min(/\d+:\d+ am/.exec(await bus.innerText())![0]);
  await p.getByRole("button", { name: "I'm leaving now" }).click(); await p.getByText(/is due$/).waitFor(); assert.ok(Math.abs(min(await big(p)) - due) <= 1, "same bus"); await clean(p, "on the way"); await snap(p, "12-on-the-way");
  await later(p, 120); assert.ok(Math.abs(min(await big(p)) - due) <= 1, "two minutes into the walk it is still your bus, not the next one");
  await p.reload(); await p.getByText(/is due$/).waitFor(); // closing the page does not lose the trip
  await later(p, (due + 2 - leave) * 60); await p.getByText(/You're there about/).waitFor(); assert.ok(min(await big(p)) > due); await p.getByText("Get off at Chinook CTrain Station").waitFor(); await clean(p, "on the bus"); await snap(p, "13-on-the-bus");
  await p.getByRole("button", { name: "I missed that bus" }).click(); await p.getByText(/is due$/).waitFor(); assert.ok(min(await big(p)) > due, "a later bus"); await snap(p, "14-missed");
  await p.getByRole("button", { name: "End this trip" }).click(); await p.getByLabel("Be there by").waitFor(); assert.deepEqual(errors, []); await c.close();
});
test("same corner twice, and short walks, get a sensible answer", async () => {
  const [p, c] = await phone(); await trip(p, "brentwood", "brentwood", "10:35"); await p.getByText("You're already there").waitFor(); await clean(p, "same corner"); await c.close();
});
test("new times appear without touching anything", async () => {
  const [p, c] = await phone(); await trip(p, "brentwood", "chinook", "10:35"); await p.locator(".answer.go").waitFor();
  const n = asked.length; boards("later.bin"); await new Promise(r => setTimeout(r, 1500)); await p.clock.runFor(30000);
  await p.waitForFunction(() => true); await new Promise(r => setTimeout(r, 300)); assert.ok(asked.length > n, "it asked again");
  const perRound = new Set(asked.filter(a => a.includes("/groups/") && !a.includes("days"))).size; assert.ok(perRound <= 12, `${perRound} groups`);
  boards("boards.bin"); await new Promise(r => setTimeout(r, 1500)); await c.close();
});
test("when the city's live data is down, it uses the timetable and says so", async () => {
  timetableOnly(); await new Promise(r => setTimeout(r, 1500));
  const [p, c] = await phone(); await trip(p, "brentwood", "chinook", "10:35"); await p.locator(".answer.go").waitFor();
  await p.getByText("The city's live data is down").waitFor(); assert.equal(await p.getByText("No live bus yet").count(), 0, "one explanation is enough"); await clean(p, "timetable"); await snap(p, "6-timetable");
  boards("boards.bin"); await new Promise(r => setTimeout(r, 1500)); await c.close();
});
test("it opens and still answers with no connection", async () => {
  const [p, c] = await phone({ sw: true }); await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); // second visit: now kept on the phone
  await trip(p, "brentwood", "chinook", "10:35"); await p.locator(".answer.go").waitFor();
  up = false; await p.reload(); await p.locator(".answer.go").waitFor(); await p.getByText(/You're offline or we are/).waitFor(); await clean(p, "offline"); await snap(p, "7-offline"); up = true; await c.close();
});
test("a phone whose clock is 10 minutes slow gets the same answer", async () => {
  const [p, c] = await phone(); await trip(p, "brentwood", "chinook", "10:35"); await p.locator(".answer.go").waitFor(); const right = min(await big(p)); await c.close();
  const [p2, c2] = await phone({ wrongBy: -600 }); await trip(p2, "brentwood", "chinook", "10:35"); await p2.locator(".answer.go").waitFor(); await p2.getByText(/City data from \d+ seconds/).waitFor(); assert.ok(Math.abs(min(await big(p2)) - right) <= 1); await c2.close();
});
test("the server never learns where you are, where you go or when", async () => {
  const [p, c] = await phone(); await trip(p, "brentwood", "chinook", "10:35"); await p.locator(".answer.go").waitFor();
  for (const a of asked) assert.match(a, /^GET \/v1\/calgary\/(network|model|push-key|(days\/[0-6]\/)?groups\/\d{1,3})$/); await c.close();
});
test("a warning sends only the bus, the stop and the phone's address, and can be turned off", async () => {
  const [p, c] = await phone({ sw: true, push: true }), net = JSON.parse(readFileSync(FIX + "network.json", "utf8")), all = placesOf(net); // buses have live times long before trains do
  const stops: number[] = net.lines.find((l: any) => l[0] === "3" && l[1].length > 40)[1], named = (from: number) => { for (const i of stops.slice(from)) { const x = all.find(x => Math.hypot(x.lat - net.stops[i][2], x.lon - net.stops[i][3]) < 0.0004); if (x && search(net, all, x.label)[0]?.label === x.label) return x.label; } throw new Error("no stop"); };
  await trip(p, named(12), named(28), "10:35"); await p.locator(".answer .big").waitFor(); await p.getByRole("button", { name: "Warn me if it comes early" }).click();
  await p.getByRole("button", { name: /Warning is on/ }).waitFor(); assert.equal(watches.length, 1); assert.deepEqual(Object.keys(watches[0].body).sort(), ["push", "stop", "told", "trip"]); assert.ok(watches[0].body.told > T);
  await snap(p, "8-warn"); await p.getByRole("button", { name: /Warning is on/ }).click(); await p.getByRole("button", { name: "Warn me if it comes early" }).waitFor(); assert.equal(watches.at(-1)!.method, "DELETE"); await c.close();
});
test("an empty push becomes a useful sentence", async () => {
  const w = { id: "x", trip: "7", stop: "100", told: T + 900, route: "3", lead: 300, offset: -21600 }, real = globalThis.fetch;
  try {
    globalThis.fetch = (async () => Response.json({ stops: { "100": [{ trip: "7", t: T + 600 }] } })) as any; assert.deepEqual((await message(w))[0], "Route 3 is 5 min early"); assert.match((await message(w))[1], /Leave by 9:28 am/);
    globalThis.fetch = (async () => Response.json({ stops: { "100": [] } })) as any; assert.match((await message(w))[0], /no longer coming/);
    globalThis.fetch = (async () => { throw new Error("offline"); }) as any; assert.match((await message(w))[0], /changed/);
  } finally { globalThis.fetch = real; }
});
test("small phones, dark mode, desktop and the record page all hold up", async () => {
  for (const [name, o] of [["320", { width: 320, height: 640 }], ["dark", { dark: true }], ["desktop", { width: 1200, height: 800 }]] as const) {
    const [p, c] = await phone(o); await trip(p, "brentwood", "chinook", "10:35"); await p.locator(".answer.go").waitFor(); await clean(p, name); await snap(p, "9-" + name);
    await p.goto("http://localhost:18080/#score"); await p.getByRole("table").waitFor(); await clean(p, name + " record"); if (name === "dark") await snap(p, "10-record"); await c.close();
  }
});
test("using your location works in Calgary and explains itself elsewhere", async () => {
  let [p, c] = await phone(); await c.grantPermissions(["geolocation"]); await c.setGeolocation({ latitude: 51.0866, longitude: -114.1325 }); // beside Brentwood station
  await p.getByText("When should I leave?").waitFor(); await p.locator(".field", { hasText: /^From/ }).click(); await p.getByRole("button", { name: /Use my location/ }).click();
  await choose(p, "To", "chinook"); await p.getByLabel("Be there by").fill("10:35"); await p.locator(".answer.go").waitFor(); await p.getByText("Where I am now").waitFor();
  await c.close(); [p, c] = await phone(); await c.grantPermissions(["geolocation"]); await c.setGeolocation({ latitude: 51.1784, longitude: -115.5708 }); await choose(p, "To", "chinook"); await p.locator(".field", { hasText: /^From/ }).click(); await p.getByRole("button", { name: /Use my location/ }).click(); await p.getByText("No stop within a 15 minute walk").waitFor();
  await c.close();
});
test("it works with a keyboard alone", async () => {
  const [p, c] = await phone(); await p.getByText("When should I leave?").waitFor();
  const until = async (re: RegExp) => { for (let i = 0; i < 15; i++) { await p.keyboard.press("Tab"); const e = await p.evaluate(() => [document.activeElement?.textContent, getComputedStyle(document.activeElement!).outlineStyle]); if (re.test(e[0]!)) { assert.equal(e[1], "solid", "focus is visible"); return; } } throw new Error("never reached " + re); };
  const box = p.getByLabel("Stop, station or corner");
  await until(/^From/); await p.keyboard.press("Enter"); await box.waitFor(); await p.keyboard.type("brentwood"); await p.keyboard.press("Enter"); await box.waitFor({ state: "detached" });
  assert.match(await p.evaluate(() => document.activeElement!.textContent!), /^From/, "focus returns to where you were");
  await until(/^To/); await p.keyboard.press("Enter"); await box.waitFor(); await p.keyboard.type("chinook"); await p.keyboard.press("Enter");
  await p.locator(".answer .big").waitFor(); await c.close();
});
