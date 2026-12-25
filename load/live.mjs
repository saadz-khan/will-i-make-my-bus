// Real feed, whole path: read a board, ask for a warning as if told a later time, wait for the phone to be called.
const api = "http://api1:8080/v1/calgary/", wait = ms => new Promise(r => setTimeout(r, ms)), now = Date.now() / 1000;
console.log((await (await fetch("http://api1:8080/metrics")).text()).split("\n").filter(l => /^boards_.*age/.test(l)).join(" | "));
const picks = [];
for (let g = 0; g < 512 && picks.length < 200; g++) { const b = await (await fetch(api + "groups/" + g)).json(); for (const s in b.stops) { const a = b.stops[s].find(a => a.live && a.t > now + 900 && a.t < now + 2400); if (a) picks.push({ trip: a.trip, stop: s, told: a.t + 200 }); } }
let ok = 0; for (const p of picks) ok += (await fetch(api + "watches/" + crypto.randomUUID(), { method: "PUT", body: JSON.stringify({ ...p, push: "http://push/x" + Math.random() }) })).status === 200;
const t = Date.now(); console.log("warnings asked for:", ok);
for (let i = 0; i < 90; i++) { await wait(1000); const s = await (await fetch("http://push/stats")).json(); if (s.riders) { await wait(3000); const e = await (await fetch("http://push/stats")).json(); console.log("phones called:", e.riders, "repeats:", e.repeats, "| first after", ((e.first - t) / 1000).toFixed(1), "s, last after", ((e.last - t) / 1000).toFixed(1), "s"); process.exit(); } }
console.log("nothing arrived"); 
