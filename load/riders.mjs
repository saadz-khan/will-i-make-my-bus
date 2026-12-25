// Steady riders against the pretend hosting. One line a second: answers, failures, how old the answers were.
// Also saves warnings and remembers which were confirmed.   usage: riders.mjs READS_PER_S SAVES_PER_S SECONDS OUT_FILE
import http from "node:http"; import { randomUUID } from "node:crypto"; import { appendFileSync, writeFileSync } from "node:fs";
const [reads, saves, seconds, out] = [+process.argv[2], +process.argv[3], +process.argv[4], process.argv[5]], agent = new http.Agent({ keepAlive: true, maxSockets: 800 });
const sec = new Map(), slot = t => { const k = Math.floor(t / 1000); if (!sec.has(k)) sec.set(k, { t: k, ok: 0, bad: 0, why: {}, old: 0, ms: [], saved: 0, refused: 0, saveMs: 0 }); return sec.get(k); };
writeFileSync(out, ""); writeFileSync(out + ".saved", "");
function call(method, path, body, headers, done) {
  const t = Date.now(); let over = false; const end = (code, text) => { if (!over) { over = true; done(code, text, Date.now() - t, t); } };
  const q = http.request({ host: "cdn", port: 8080, method, path, agent, timeout: 10000, headers }, r => { let b = "", n = 0; r.on("data", d => { if (n < 80) b += d.subarray(0, 80).toString("latin1"); n += d.length; }); r.on("end", () => end(r.statusCode, b)); r.on("error", () => end("cut")); });
  q.on("timeout", () => q.destroy(new Error("slow"))); q.on("error", e => end(e.message === "slow" ? "slow" : "lost")); q.end(body);
}
const start = Date.now(); let n = 0, w = 0;
const timer = setInterval(() => {
  const el = (Date.now() - start) / 1000; if (el > seconds) { clearInterval(timer); setTimeout(() => { flush(Infinity); process.exit(0); }, 11000); return; }
  for (; n < el * reads; n++) call("GET", "/v1/calgary/groups/" + Math.floor(Math.random() ** 2 * 512), null, {}, (c, b, ms, t) => { const s = slot(t); if (c === 200) { s.ok++; const at = /"at":(\d+)/.exec(b); if (at) s.old = Math.max(s.old, Math.round(Date.now() / 1000 - at[1])); } else { s.bad++; s.why[c] = (s.why[c] ?? 0) + 1; } s.ms.push(ms); });
  for (; w < el * saves; w++) { const id = randomUUID(), body = JSON.stringify({ trip: "99999999", stop: "1", told: Math.floor(Date.now() / 1000) + 20000, push: "http://push/" + id });
    call("PUT", "/v1/calgary/watches/" + id, body, { "content-type": "application/json", "content-length": body.length, "x-lab-rider": `10.${w >> 16 & 255}.${w >> 8 & 255}.${w & 255}` }, (c, _, ms, t) => { const s = slot(t); if (c === 200) { s.saved++; appendFileSync(out + ".saved", id + "\n"); } else { s.refused++; s.why["save " + c] = (s.why["save " + c] ?? 0) + 1; } s.saveMs = Math.max(s.saveMs, ms); }); }
}, 5);
function flush(before) { for (const [k, s] of [...sec].sort((a, b) => a[0] - b[0])) if (k < before) { s.ms.sort((a, b) => a - b); s.p99 = s.ms[Math.floor(s.ms.length * .99)]; delete s.ms; appendFileSync(out, JSON.stringify(s) + "\n"); sec.delete(k); } }
setInterval(() => flush(Date.now() / 1000 - 12), 1000);
