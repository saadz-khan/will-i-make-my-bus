// Everything the page downloads. The server only ever sees which group of about 12 stops was read.
import { GROUPS, groupOf, type Arrival, type Boards, type Model, type Network, type Pair } from "../../shared/plan.ts";

const API = "/v1/calgary/";
export type Score = { from: number; to: number; days: number; rows: { promised: number; minutesAhead: number; delivered: number | null; checked: number; buses: number; refused: number }[] };
export let skew = 0; // how wrong this phone's clock is, in seconds
export const nowS = () => Date.now() / 1000 + skew;

const PATIENT = 60_000; // a very weak signal needs half a minute for the first visit. Giving up early only starts it again from zero
/** `saved`: seconds since this phone downloaded it, or 0 if it is new. */
async function get<T>(path: string, ms = PATIENT): Promise<{ data: T; saved: number; failed: boolean }> {
  const r = await fetch(API + path, { signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  if (!r.headers.has("x-saved") && !navigator.serviceWorker?.controller) unsaved.add(path);
  const saved = Number(r.headers.get("x-saved") ?? 0), date = Date.parse(r.headers.get("date") ?? "") / 1000;
  if (!r.headers.has("x-saved") && !r.headers.has("age") && date) { const off = date - Date.now() / 1000; skew = Math.abs(off) > 45 ? off : 0; }
  return { data: await r.json(), saved, failed: r.headers.has("x-offline") };
}
/** Tries again with growing, random pauses, so a million phones never come back in step. */
export async function patiently<T>(path: string, tries = 4): Promise<T> {
  for (let i = 0; ; i++) try { return (await get<T>(path)).data; } catch (e) {
    if (i + 1 >= tries) throw e;
    await new Promise(r => setTimeout(r, 1000 * 2 ** i * (0.5 + Math.random())));
  }
}
export const loadNetwork = () => patiently<Network>("network");
/** On the first visit everything arrives before the page's helper (sw.ts) is there to save it. Once it is, ask again for each: the browser still has them, so this costs no data. */
const unsaved = new Set<string>();
export const saveForLater = () => { if (navigator.serviceWorker?.controller) for (const p of unsaved) { unsaved.delete(p); void fetch(API + p).catch(() => {}); } };
export const loadModel = () => patiently<Model>("model");
export const loadScore = () => patiently<Score>("score", 2);
export const pushKey = () => patiently<{ key: string | null }>("push-key", 1).then(r => r.key).catch(() => null);

type LiveGroup = { group: number; at: number; asOf: number; stops: Record<string, Arrival[]> };
type DayGroup = { group: number; day: string; stops: Record<string, [number, string, string, string, number][]> };
const OFFLINE = 60, AHEAD = 5400, MOST = 30, TOO_OLD = 600;
const kept = new Map<string, DayGroup>(); // timetables do not change during a day

async function dayGroup(day: string, g: number): Promise<DayGroup | null> {
  const k = `${day}/${g}`, old = kept.get(k);
  if (old) return old;
  const weekday = (new Date(day + "T00:00:00Z").getUTCDay() + 6) % 7;
  try {
    const { data } = await get<DayGroup>(`days/${weekday}/groups/${g}`);
    if (data.day !== day) return null; // last week's file: say nothing rather than something wrong
    kept.set(k, data);
    return data;
  } catch { return null; }
}

export type News = { boards: Boards; asOf: number; offline: boolean; got: boolean };
/** Live times where we have them, the printed timetable after that. */
export async function loadBoards(net: Network, ps: Pair[], until: number): Promise<News> {
  const stops = [...new Set(ps.flatMap(p => [net.stops[p.from][0], net.stops[p.to][0]]))], groups = [...new Set(stops.map(groupOf))].filter(g => g < GROUPS);
  const days = net.days.filter((d, i) => i === 0 || Date.parse(d + "T00:00:00Z") / 1000 - net.offset < until);
  const [live, ...timetables] = await Promise.all([
    Promise.all(groups.map(g => get<LiveGroup>("groups/" + g).catch(() => null))),
    ...days.map(d => Promise.all(groups.map(g => dayGroup(d, g)))),
  ] as [Promise<({ data: LiveGroup; saved: number; failed: boolean } | null)[]>, ...Promise<(DayGroup | null)[]>[]]);
  const boards: Boards = new Map(), now = nowS();
  let asOf = Infinity, offline = false, got = false;
  for (const stop of stops) {
    const g = groups.indexOf(groupOf(stop)), l = live[g];
    if (!l || l.failed || l.saved > OFFLINE) offline = true;
    const fresh = l && now - l.data.at < TOO_OLD ? l.data : null, near = fresh?.stops[stop] ?? [];
    const cover = !fresh ? 0 : near.length >= MOST ? near[near.length - 1].t : fresh.at + AHEAD;
    const seen = new Set<string>(), later: Arrival[] = [];
    for (const t of timetables) {
      if (t[g]) got = true;
      for (const [when, route, to, trip, seq] of t[g]?.stops[stop] ?? []) {
        const k = `${trip}/${seq}/${when}`;
        if (when > cover && !seen.has(k)) { seen.add(k); later.push({ t: when, route, to, trip, seq, live: 0 }); }
      }
    }
    if (fresh) { got = true; asOf = Math.min(asOf, fresh.asOf); }
    boards.set(stop, { asOf: fresh?.asOf ?? 0, arrivals: [...near, ...later].sort((a, b) => a.t - b.t) });
  }
  return { boards, asOf: asOf === Infinity ? 0 : asOf, offline, got };
}

// ---- places. One entry per corner, not one per side of the street.
export type Place = { label: string; lat: number; lon: number; train: boolean; stop?: string };
const SMALL: Record<string, string> = { ST: "St", AV: "Av", DR: "Dr", RD: "Rd", BV: "Blvd", TR: "Tr", CR: "Cres", CTRAIN: "CTrain", STN: "Station", NW: "NW", NE: "NE", SW: "SW", SE: "SE", CTR: "Centre" };
const SIDE: Record<string, string> = { NB: "northbound", SB: "southbound", EB: "eastbound", WB: "westbound" };
export const nice = (s: string) => s.replace(/^(NB|SB|EB|WB)\s+/, "").replace(/\s*\((Free Fare Zone|[NSEW]B)\)|\s+[NSEW]B$/g, "").replace(/\b(LRT|CTrain) (Station|Stn)\b/, "CTrain Station").replace(/\s*@\s*/g, " at ").split(/\s+/).map(w => SMALL[w] ?? w).join(" ");
/** Signs on buses shout. "SOMERSET-BRIDLEWOOD" -> "Somerset-Bridlewood" */
export const sign = (s: string) => /[a-z]/.test(s) ? nice(s) : nice(s.toLowerCase().replace(/(^|[^a-z'])([a-z])/g, (_, a, b) => a + b.toUpperCase())).replace(/\b(Nw|Ne|Sw|Se|Lrt|Brt|Sait|Mru|Max)\b/g, w => w.toUpperCase());
export const side = (s: string) => SIDE[s.slice(0, 2)] && s[2] === " " ? SIDE[s.slice(0, 2)] : "";
export function placesOf(net: Network): Place[] {
  const trains = new Set(net.trains), on = new Set(net.lines.filter(l => trains.has(l[0])).flatMap(l => l[1])), by = new Map<string, { label: string; at: [number, number][]; train: boolean }>();
  net.stops.forEach(([, name, lat, lon], i) => {
    const label = nice(name), key = label.toLowerCase().split(" at ").map(x => x.replace(/[^a-z0-9]/g, "")).sort().join("|"), old = by.get(key);
    if (old) { old.at.push([lat, lon]); old.train ||= on.has(i); } else by.set(key, { label, at: [[lat, lon]], train: on.has(i) });
  });
  return [...by.values()].map(p => ({ label: p.label, train: p.train, lat: p.at.reduce((s, x) => s + x[0], 0) / p.at.length, lon: p.at.reduce((s, x) => s + x[1], 0) / p.at.length }));
}
export function search(net: Network, places: Place[], text: string, most = 8): Place[] {
  const q = text.trim().toLowerCase();
  if (/^\d{4}$/.test(q)) { const s = net.stops.find(s => s[0] === q); if (s) return [{ label: `Stop ${s[0]}: ${nice(s[1])}`, lat: s[2], lon: s[3], train: false, stop: s[0] }]; }
  const words = q.replace(/\bavenue\b|\bave\b/g, "av").replace(/\bstreet\b/g, "st").replace(/[^\w ]/g, " ").split(/\s+/).filter(w => w && w !== "at" && w !== "and");
  if (!words.length) return [];
  const scored: [number, Place][] = [];
  for (const p of places) {
    const parts = p.label.toLowerCase().split(/[^\w]+/);
    if (words.every(w => parts.some(x => /^\d+$/.test(w) ? x === w : x.startsWith(w)))) scored.push([(p.train ? 0 : 10) + (parts[0].startsWith(words[0]) ? 0 : 5) + p.label.length / 100, p]);
  }
  return scored.sort((a, b) => a[0] - b[0]).slice(0, most).map(x => x[1]);
}
