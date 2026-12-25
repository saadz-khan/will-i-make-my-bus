// Pretend city data site: hands out the newest real file our recorder saved, so the lab adds no load to the city.
// curl -X POST city/mood/<ok|down|slow|cut|frozen> changes how it behaves.
import { createServer } from "node:http"; import { readdirSync, readFileSync } from "node:fs"; import { gunzipSync } from "node:zlib";
const H = "/data/history/", KIND = { "gs4m-mdc2": "tu", "am7c-qe3u": "vp", "jhgn-ynqj": "al" }; let mood = "ok", held = {};
const newest = k => { const day = readdirSync(H).filter(d => /^20/.test(d)).sort().at(-1), f = readdirSync(H + day).filter(f => f.startsWith(k + "_")).sort().at(-1); return H + day + "/" + f; };
createServer((q, r) => {
  const m = /^\/mood\/(\w+)/.exec(q.url); if (m) { mood = m[1]; held = {}; console.log(mood); return r.end(mood); }
  if (mood === "down") { r.statusCode = 503; return r.end(); }
  if (mood === "slow") return setTimeout(() => r.destroy(), 30000);
  const id = /download\/([\w-]+)/.exec(q.url)?.[1]; if (id === "npk7-z3bj") { r.setHeader("etag", '"t"'); return q.headers["if-none-match"] ? (r.statusCode = 304, r.end()) : r.end(readFileSync("/data/live-gtfs/calgary.zip")); }
  if (!KIND[id]) { r.statusCode = 404; return r.end(); }
  const f = mood === "frozen" ? held[id] ??= newest(KIND[id]) : newest(KIND[id]), tag = `"${f}${mood}"`; r.setHeader("etag", tag);
  if (q.headers["if-none-match"] === tag) { r.statusCode = 304; return r.end(); }
  const b = gunzipSync(readFileSync(f)); r.end(mood === "cut" ? b.subarray(0, 4096 * Math.floor(b.length / 9000)) : b);
}).listen(80);
