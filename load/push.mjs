// Pretend phone push service: slow, sometimes busy, sometimes the rider is gone. Counts what each rider received.
import { createServer } from "node:http";
const seen = new Map(), at = []; let busy = 0, gone = 0; const mood = JSON.parse(process.env.MOOD ?? "{}");
createServer((q, r) => {
  if (q.url === "/stats") { const v = [...seen.values()]; r.end(JSON.stringify({ riders: seen.size, repeats: v.reduce((a, b) => a + b - 1, 0), busy, gone, first: at[0], last: at.at(-1) })); return; }
  if (q.url === "/reset") { seen.clear(); at.length = 0; busy = gone = 0; return r.end(); }
  setTimeout(() => {
    const id = q.headers.topic, k = parseInt(id.slice(-4), 16);
    if (mood.gone && k % 50 === 0) { gone++; r.writeHead(410); return r.end(); }
    if (mood.busy && Math.random() < mood.busy) { busy++; r.writeHead(503); return r.end(); }
    seen.set(id, (seen.get(id) ?? 0) + 1); at.push(Date.now()); r.writeHead(201); r.end();
  }, (mood.ms ?? 50) * (0.5 + Math.random()));
}).listen(80);
