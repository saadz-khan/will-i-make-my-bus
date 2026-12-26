// Fixed-rate load generator. Requests leave on schedule even when the server is slow, and waiting counts
// as latency, so a stall cannot hide. usage: gun.mjs '{"host","port","rate","seconds","conns","workers","mode","each"}'
// "each": also print, for every second, how many requests were due and how many of those were answered.
import { Worker, isMainThread, workerData, parentPort } from "node:worker_threads";
import net from "node:net";
import { readFileSync } from "node:fs";
const o = isMainThread ? JSON.parse(process.argv[2]) : workerData;
if (isMainThread) {
  const W = o.workers ?? 4, all = [];
  await Promise.all(Array.from({ length: W }, (_, i) => new Promise((ok, no) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { ...o, i, W } });
    w.on("message", m => { all.push(m); ok(); }); w.on("error", no);
  })));
  const h = new Float64Array(all.reduce((s, m) => s + m.lat.length, 0)); let k = 0;
  for (const m of all) { h.set(m.lat, k); k += m.lat.length; } h.sort();
  const p = q => h.length ? +h[Math.min(h.length - 1, Math.floor(q * h.length))].toFixed(1) : null, codes = {}, cache = {};
  const each = o.each ? Array.from({ length: o.seconds }, (_, i) => all.reduce((a, m) => a + (m.ok[i] ?? 0), 0)) : undefined;
  let unsent = 0, broken = 0, bytes = 0;
  for (const m of all) { unsent += m.unsent; broken += m.broken; bytes += m.bytes; for (const c in m.codes) codes[c] = (codes[c] ?? 0) + m.codes[c]; for (const c in m.cache) cache[c] = (cache[c] ?? 0) + m.cache[c]; }
  console.log(JSON.stringify({ name: o.name, asked: o.rate, got: Math.round(h.length / o.seconds), p50: p(.5), p95: p(.95), p99: p(.99), p999: p(.999), max: p(1), codes, cache, unsent, broken, mbps: Math.round(bytes * 8 / o.seconds / 1e6), each, started: o.each && all[0].started }));
} else {
  const stops = o.stops ?? JSON.parse(readFileSync("/data/stops.json", "utf8"));
  // A few stops are far busier than the rest (Zipf).
  const cum = []; let s = 0; for (let r = 1; r <= stops.length; r++) cum.push(s += 1 / r);
  const pick = () => { const x = Math.random() * s; let a = 0, b = cum.length - 1; while (a < b) { const m = (a + b) >> 1; cum[m] < x ? a = m + 1 : b = m; } return stops[a]; };
  const group = t => { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619) >>> 0; return h % 512; };
  const known = stops.map(group), at = new Map(stops.map((x, i) => [x, known[i]]));
  let n = 0;
  const base = "/v1/calgary/groups/";
  const path = () => o.mode === "one" ? base + known[0]
    : o.mode === "junk" ? [() => base + "x" + Math.random().toString(36).slice(2), () => base + Math.floor(Math.random() * 1000), () => base + at.get(pick()) + "?r=" + Math.random(), () => "/v1/calgary/stops/" + Math.floor(Math.random() * 1e9)][n++ & 3]()
    : o.mode === "page" ? (x => x < 0.9 ? base + at.get(pick()) : x < 0.995 ? `/v1/calgary/days/${o.day}/groups/` + at.get(pick()) : "/v1/calgary/model")(Math.random()) // what phones really ask for
    : base + at.get(pick());
  const ok = [], lat = [], codes = {}, cache = {}, queue = [], free = []; let broken = 0, bytes = 0, open = 0, closing = false, t0 = 0, started = 0;
  const C = Math.ceil((o.conns ?? 256) / o.W);
  function dial() {
    const c = net.connect({ host: o.host, port: o.port ?? 8080, noDelay: true }); c.buf = null; c.t = 0; open++;
    c.on("connect", () => next(c));
    c.on("data", d => {
      bytes += d.length; c.buf = c.buf ? Buffer.concat([c.buf, d]) : d;
      const e = c.buf.indexOf("\r\n\r\n"); if (e < 0) return;
      if (c.need === undefined) { const h = c.buf.latin1Slice(0, e), m = /content-length: (\d+)/i.exec(h); c.need = e + 4 + (m ? +m[1] : 0); c.at = /transfer-encoding: chunked/i.test(h) ? e + 4 : -1; c.code = h.slice(9, 12); const x = /x-cache: (\w+)/i.exec(h); c.x = x?.[1]; c.shut = /connection: close/i.test(h); }
      while (c.at >= 0) { // answers sent in pieces: "size, piece" until a piece of size 0
        const l = c.buf.indexOf("\r\n", c.at); if (l < 0) return;
        const size = parseInt(c.buf.latin1Slice(c.at, l), 16); c.need = l + 4 + size; if (c.buf.length < c.need) return;
        c.at = size ? c.need : -1;
      }
      if (c.buf.length < c.need) return;
      if (!c.t) return c.destroy(); // server closing a connection we never used: not an answer to anything
      lat.push(performance.now() - c.t); if (c.code === "200") { const k = Math.floor((c.t - t0) / 1000); ok[k] = (ok[k] ?? 0) + 1; } codes[c.code] = (codes[c.code] ?? 0) + 1; if (c.x) cache[c.x] = (cache[c.x] ?? 0) + 1;
      c.t = 0; c.buf = null; c.need = undefined;
      if (c.shut) c.destroy(); else next(c);
    });
    const lost = () => { if (c.dead) return; c.dead = true; open--; const i = free.indexOf(c); if (i >= 0) free.splice(i, 1); if (c.t) { broken++; codes.lost = (codes.lost ?? 0) + 1; } if (!closing) setTimeout(dial, 20); };
    c.on("error", lost); c.on("close", lost);
  }
  function fire(c, t) { c.t = t; c.write(`GET ${path()} HTTP/1.1\r\nHost: a\r\nAccept-Encoding: gzip\r\n\r\n`); }
  function next(c) { const t = queue.shift(); if (t !== undefined) fire(c, t); else free.push(c); }
  for (let i = 0; i < C; i++) dial();
  await new Promise(r => setTimeout(r, 500));
  t0 = performance.now(); started = Date.now(); const rate = o.rate / o.W, end = o.seconds * 1000; let sent = 0;
  await new Promise(done => { const tick = () => {
    const el = performance.now() - t0, due = Math.min(Math.floor(rate * o.seconds), Math.floor(el * rate / 1000) + 1); // request n leaves at n/rate, not one gap late
    for (; sent < due; sent++) { const t = t0 + sent * 1000 / rate, c = free.pop(); c ? fire(c, t) : queue.push(t); }
    el < end ? setImmediate(tick) : done(); }; tick(); });
  await new Promise(r => setTimeout(r, 1500)); closing = true;
  parentPort.postMessage({ ok, started, lat: Float64Array.from(lat), codes, cache, unsent: queue.length, broken, bytes }); setTimeout(() => process.exit(0), 50);
}
