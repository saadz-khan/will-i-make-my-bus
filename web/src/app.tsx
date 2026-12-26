import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { answer, changes, clock, footSeconds, inTwenty, near, pairs, rides, twenty, type Answer, type Model, type Network, type Ride } from "../../shared/plan.ts";
import { loadBoards, loadModel, loadNetwork, loadScore, nice, nowS, sign, placesOf, pushKey, saveForLater, search, side, type News, type Place, type Score } from "./data.ts";
import { aboard, follow, type Going } from "./going.ts";
import { cancel, savedWarning, warn, type Saved } from "./warn.ts";

type Walks = { on: number; off: number };
type Trip = { from: Place | null; to: Place | null; by: string; want: number; ready: number };
const KEEP = "trip-1", GOING = "going-1", RECENT = "recent-1", WALK_MOST = 15 * 60;
const read = <T,>(k: string, or: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? "") ?? or; } catch { return or; } };
const store = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: works, just forgets */ } };
const mins = (s: number) => { const m = Math.max(0, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim(); };

/** The next time the clock in Calgary shows hh:mm. */
export function nextTime(hhmm: string, now: number, offset: number) {
  const [h, m] = hhmm.split(":").map(Number), midnight = Math.floor((now + offset) / 86400) * 86400 - offset, t = midnight + h * 3600 + m * 60;
  return t > now ? t : t + 86400;
}
const soon = (now: number, offset: number) => { const s = Math.ceil((now + 3600) / 300) * 300 + offset, d = ((s % 86400) + 86400) % 86400; return `${String(Math.floor(d / 3600)).padStart(2, "0")}:${String(Math.floor(d % 3600 / 60)).padStart(2, "0")}`; };

function Picker({ net, places, title, onPick, onClose }: { net: Network; places: Place[]; title: string; onPick: (p: Place) => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null), [q, setQ] = useState(""), [note, setNote] = useState("");
  const found = useMemo(() => search(net, places, q), [net, places, q]), recent = read<Place[]>(RECENT, []);
  useEffect(() => { box.current?.showModal(); input.current?.focus(); }, []); // in this order, so closing hands focus back
  const pick = (p: Place) => { if (p.label !== "Where I am now") store(RECENT, [p, ...recent.filter(r => r.label !== p.label)].slice(0, 5)); box.current?.close(); onPick(p); };
  const here = () => {
    setNote("Finding you…");
    if (!navigator.geolocation) return setNote("This browser can't share your location. Search for a stop instead.");
    navigator.geolocation.getCurrentPosition(
      g => pick({ label: "Where I am now", lat: g.coords.latitude, lon: g.coords.longitude, train: false }),
      () => setNote("We couldn't get your location. Allow it in your browser's settings, or search for a stop."), { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
  };
  const list = q.trim() ? found : recent;
  return <dialog ref={box} className="picker" aria-label={title} onClose={onClose} onClick={e => { if (e.target === box.current) onClose(); }}>
    <form method="dialog" onSubmit={e => { e.preventDefault(); if (list[0]) pick(list[0]); }}>
      <div className="pickhead"><h2>{title}</h2><button type="button" className="quiet" onClick={onClose}>Close</button></div>
      <label htmlFor="q">Stop, station or corner</label>
      <input ref={input} id="q" type="search" value={q} onChange={e => { setQ(e.target.value); setNote(""); }} placeholder="Brentwood, or 14 St at 5 Av" autoComplete="off" enterKeyHint="go" />
      <button type="button" className="row" onClick={here}>Use my location <small>It stays on this phone</small></button>
      <p role="status" className="note">{note || (q.trim() && !found.length ? "Nothing matches. Try the 4-digit number on the stop sign, or a nearby street." : "")}</p>
      {!q.trim() && recent.length > 0 && <h3>Recent</h3>}
      <ul>{list.map(p => <li key={p.label}><button type="button" className="row" onClick={() => pick(p)}>{p.label}{p.train && <small>CTrain</small>}</button></li>)}</ul>
    </form>
  </dialog>;
}

/** Twenty equally likely buses, and the moment you reach the stop. */
function Dots({ m, r, at, offset }: { m: Model; r: Ride; at: number; offset: number }) {
  const xs = twenty(m, r).map(x => r.bus + x), step = 60, lo = Math.floor((Math.min(xs[0], at) - 30) / step) * step, hi = Math.ceil((Math.max(xs[19], r.bus) + 60) / step) * step;
  const W = 320, H = 92, w = W / ((hi - lo) / step), R = Math.min(6, w / 2 - 0.75), high = new Map<number, number>();
  const caught = xs.filter(x => x >= at).length;
  return <figure>
    <svg viewBox={`0 0 ${W} ${H + 24}`} role="img" aria-label={`Out of 20 buses like this one, ${caught} come after you reach the stop at ${clock(at, offset)}.`}>
      {xs.map((x, i) => { const c = Math.floor((x - lo) / step), n = high.get(c) ?? 0; high.set(c, n + 1); return <circle key={i} cx={(c + 0.5) * w} cy={H - 6 - n * Math.min(13, (H - 12) / 7)} r={R} className={x >= at ? "dot" : "dot missed"} />; })}
      <line x1={(at - lo) / step * w} x2={(at - lo) / step * w} y1="0" y2={H} className="you" />
      <line x1="0" x2={W} y1={H} y2={H} className="axis" />
      <text x={Math.min(W - 2, Math.max(2, (at - lo) / step * w))} y={H + 18} textAnchor={(at - lo) / step * w < 60 ? "start" : (at - lo) / step * w > W - 60 ? "end" : "middle"}>You're there {clock(at, offset)}</text>
    </svg>
    <figcaption>Each dot is one of 20 likely times for {r.then ? "your first bus" : "this bus"}. {caught < 20 ? "Hollow dots are buses you'd miss." : "You'd catch all of them."}</figcaption>
  </figure>;
}

function Steps({ net, r, trip, walk, offset }: { net: Network; r: Ride; trip: Trip; walk: Walks; offset: number }) {
  const name = (id: string) => net.stops.find(s => s[0] === id)![1], line = (route: string, to: string) => `${net.trains.includes(route) ? "CTrain" : "Route"} ${route}${to && ` to ${sign(to)}`}`, stop = (id: string) => { const s = side(name(id)); return `Stop ${id}${s && `, ${s} side`}`; }, t = r.then;
  const due = (at: number, live: boolean) => `Expected ${clock(at, offset)}${live ? ", live" : ", from the printed timetable"}`;
  return <ol className="steps">
    {trip.ready > 0 && <li><b>Get ready</b><span>{mins(trip.ready * 60)}</span></li>}
    <li><b>Walk to {nice(name(r.from))}</b><span>{walk.on < 45 ? "You're beside it" : mins(walk.on)}. {stop(r.from)}</span></li>
    <li><b>{line(r.route, r.to)}</b><span>{due(r.bus, r.live)}</span></li>
    {t && <><li><b>Change at {nice(name(t.board))}</b><span>There about {clock(t.off_at, offset)}. {t.walk < 45 ? "" : `${mins(t.walk)} walk. `}{stop(t.board)}</span></li>
      <li><b>{line(t.route, t.to)}</b><span>{due(t.bus, t.live)}</span></li></>}
    <li><b>Get off at {nice(name(t?.off ?? r.dest))}</b><span>{walk.off < 45 ? "" : `Then walk ${mins(walk.off)}. `}Usually there {clock(r.arrive, offset)}</span></li>
  </ol>;
}

/** After "I'm leaving now": your bus, then the bus you're on, then done. */
function OnTheWay({ net, boards, g, r, now, cityUp, setGoing }: { net: Network; boards: Parameters<typeof aboard>[1]; g: Going; r: Ride | null; now: number; cityUp: boolean; setGoing: (g: Going | null) => void }) {
  const o = net.offset, line = (route: string) => `${net.trains.includes(route) ? "CTrain" : "Route"} ${route}`, name = (id: string) => nice(net.stops.find(s => s[0] === id)![1]);
  const end = <button className="quiet" onClick={() => setGoing(null)}>End this trip</button>;
  if (r) { const n = inTwenty(r.chanceNow), late = r.chanceNow < 0.5; return <section className={"answer " + (late ? "late" : n >= 16 ? "go" : "hurry")} aria-live="polite" aria-atomic="true">
    <h2>{line(r.route)} is due</h2><p className="big">{clock(r.bus, o)}</p>
    <p className="odds">at {name(r.from)}, stop {r.from}. {late ? <>You probably won't make {clock(g.by, o)}. {r.sureBy < Infinity && <>Tell them {safe(r.sureBy, o)}.</>}</> : <><b>{n} in 20</b> chance you're there by {clock(g.by, o)}.</>}</p>
    {!r.live && cityUp && <p className="odds">That's the printed time. No live time yet.</p>}
    <div className="ends">{end}</div></section>; }
  if (!g.trip) return <section className="answer late"><h2>No more buses for this trip</h2><p>We looked an hour past {clock(g.by, o)}. Try a nearby stop.</p><div className="ends">{end}</div></section>;
  const x = aboard(net, boards, g, now), there = x.arrive < now, late = x.arrive > g.by;
  return <section className={"answer " + (there ? "wait" : late ? "late" : "go")} aria-live="polite" aria-atomic="true">
    {there ? <h2>You should be there by now</h2> : x.arrive === Infinity ? <><h2>On {line(g.route)}</h2><p className="odds">We can't see a {line(x.change!.route)} to change to in the next while.</p></>
      : <><h2>On {line(g.route)}. You're there about</h2><p className="big">{clock(x.arrive, o)}</p><p className="odds">{late ? `That's ${mins(x.arrive - g.by)} late for ${clock(g.by, o)}.` : `${mins(g.by - x.arrive)} to spare.`}{!x.live && cityUp && " Partly from the printed timetable."}</p></>}
    {!there && x.change?.bus && <p className="odds">Change at {name(x.change.stop)} about {clock(x.change.at, o)}, stop {x.change.stop}. {line(x.change.route)} is due {clock(x.change.bus, o)}.</p>}
    {!there && <p className="odds">Get off at {name(g.then?.off ?? g.off)}.</p>}
    <div className="ends">{!there && <button className="quiet" onClick={() => setGoing({ ...g, trip: null, missed: [...g.missed, g.trip!] })}>I missed that bus</button>}{end}</div>
  </section>;
}

function Result({ net, m, a, trip, by, now, walkOf, warnKey, cityUp, onLeave }: { net: Network; m: Model; a: Answer; trip: Trip; by: number; now: number; walkOf: (r: Ride) => { on: number; off: number }; warnKey: string | null; cityUp: boolean; onLeave: (r: Ride) => void }) {
  const o = net.offset, r = a.ride, odds = a.kind === "late" ? 0 : a.odds, n = inTwenty(odds), left = a.kind === "late" ? 0 : a.leaveAt - now;
  const [w, setW] = useState<Saved | null>(null), [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { void savedWarning().then(setW); }, []);
  const leave = a.kind === "late" ? r?.sureLeave ?? now : a.leaveAt, on = !!(w && r && w.trip === r.trip && w.told > now);
  const toggle = async () => {
    if (!r || !warnKey) return;
    setBusy(true); setNote("");
    try { if (on) { await cancel(w!); setW(null); } else setW(await warn(r, Math.max(0, r.bus - (r.leaveBy ?? now)), o, warnKey)); }
    catch (e) { setNote((e as Error).message); } finally { setBusy(false); }
  };
  // Nobody wants to leave earlier and get there later, so such choices are left out.
  const worth = a.others.filter(x => a.kind !== "go" || ![r!, ...a.others].some(y => y !== x && y.leaveBy! >= x.leaveBy! && y.arrive <= x.arrive));
  if (!r) return <section className="answer late"><h2>No bus can get you there by {clock(by, o)}</h2><p>We looked an hour past that too. Try a later time or a nearby stop.</p></section>;
  return <>
    <section className={"answer " + a.kind} aria-live="polite" aria-atomic="true">
      {a.kind === "go" && <><h2>{left < 60 ? "Leave" : "Leave by"}</h2><p className="big">{left < 60 ? "Now" : clock(a.leaveAt, o)}</p>
        <p className="odds">{left >= 60 && <>In {mins(left)}. </>}<b>{n} in 20</b> chance you're there by {clock(by, o)}.</p></>}
      {a.kind === "hurry" && <><h2>{left < 60 ? "Not certain" : "Not certain. Leave by"}</h2><p className="big">{left < 60 ? "Go now" : clock(a.leaveAt, o)}</p>
        <p className="odds"><b>{n} in 20</b> chance you're there by {clock(by, o)}.{r.sureBy < Infinity && <> Tell them {safe(r.sureBy, o)} to be safe.</>}</p></>}
      {a.kind === "late" && <><h2>You probably won't make {clock(by, o)}</h2><p className="big">{safe(r.sureBy, o)}</p>
        <p className="odds">is a time you can promise if you leave {r.sureLeave - now < 60 ? "now" : `by ${clock(r.sureLeave, o)}`}.</p></>}
      {leave - now < 1800 && <button className="main" onClick={() => onLeave(r)}>I'm leaving now</button>}
    </section>
    {!r.live && cityUp && <p className="flag">{r.then ? "No live time for your first bus yet, so this uses the printed timetable." : net.trains.includes(r.route) ? "No live time for this train yet, so this uses the printed timetable. Trains get one shortly before they set off." : "No live time for this bus yet, so this uses the printed timetable."}</p>}
    <section className="card"><Dots m={m} r={r} at={leave + walkOf(r).on + trip.ready * 60} offset={o} /><Steps net={net} r={r} trip={trip} walk={walkOf(r)} offset={o} />
      {warnKey && r.live && <><button className="main plain" onClick={toggle} disabled={busy} aria-pressed={on}>{busy ? "One moment…" : on ? "Warning is on. Turn it off" : "Warn me if it comes early"}</button><p role="status" className="note">{note}</p></>}
      {needsHome && r.live && <p className="note">Want a warning if it comes early? On an iPhone, first add this page to your Home Screen: tap Share, then Add to Home Screen.</p>}
    </section>
    {worth.length > 0 && <section><h3>Other choices</h3><ul className="others">{worth.map(x => <li key={x.trip + x.then?.route + x.bus}>
      <span className="route">{x.route}{x.then && ` + ${x.then.route}`}</span><span>{a.kind === "go" ? <>Leave by <b>{clock(x.leaveBy!, o)}</b></> : <>Bus at <b>{clock(x.bus, o)}</b></>}</span>
      <span className="num">{a.kind === "late" ? `Safe by ${safe(x.sureBy, o)}` : a.kind === "go" ? `there ${clock(x.arrive, o)}` : `${inTwenty(x.chanceNow)} in 20`}</span></li>)}</ul></section>}
  </>;
}

function ScorePage() {
  const [s, setS] = useState<Score | null | "none">(null);
  useEffect(() => { loadScore().then(setS, () => setS("none")); }, []);
  const day = (t: number) => new Date(t * 1000).toLocaleDateString("en-CA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return <main className="score"><h1>Are we right?</h1><p>When we say 95%, you should be on time 95 times in 100. We check that against buses that have already run, using only what we knew at the time.</p>
    {s === null && <p role="status">Loading…</p>}{s === "none" && <p role="status">We can't load the record right now. Try again in a minute.</p>}
    {s && s !== "none" && <><table><thead><tr><th scope="col">We promised</th><th scope="col">Minutes ahead</th><th scope="col" className="num">On time</th><th scope="col" className="num">Trips</th></tr></thead>
      <tbody>{s.rows.filter(r => r.checked >= 20).map((r, i) => <tr key={i}><td>{Math.round(r.promised * 100)}%</td><td>{r.minutesAhead}</td><td className="num"><b>{(r.delivered! * 100).toFixed(1)}%</b></td><td className="num">{r.checked}</td></tr>)}</tbody></table>
      <p>{s.days < 14 && <b>Early days: </b>}checked on {s.days === 1 ? "one morning" : `${s.days} days`}, up to {day(s.to)}. Some rides share a bus, so there's less evidence here than the trip count suggests.</p></>}
    <h2>How it works</h2><p>The city says when each bus should come. We record what it says and what the bus then does. From that we learn how wrong the city usually is 5, 10 or 30 minutes ahead, and leave you that much room.</p>
    <h2>What we don't know about you</h2><p>Your location, your trip and your deadline stay on this phone. Our server sees a request for a group of about 12 stops. If you ask for a warning, it also gets the bus, the stop and an address for reaching your phone, all deleted soon after the bus.</p>
    <p><a href="#">Back to your trip</a></p></main>;
}

function App() {
  const [net, setNet] = useState<Network | null>(null), [m, setM] = useState<Model | null>(null), [broken, setBroken] = useState(false), [key, setKey] = useState<string | null>(null);
  const [trip, setTrip] = useState<Trip>(() => read<Trip>(KEEP, { from: null, to: null, by: "", want: 0.95, ready: 2 }));
  const [going, setGoing] = useState<Going | null>(() => { const g = read<Going | null>(GOING, null); return g && g.by + 3600 > Date.now() / 1000 ? g : null; });
  const [picking, setPicking] = useState<"from" | "to" | null>(null), [news, setNews] = useState<{ of: string; news: News } | null>(null), [now, setNow] = useState(nowS), [view, setView] = useState(location.hash);
  const start = useCallback(() => { setBroken(false); Promise.all([loadNetwork(), loadModel()]).then(([n, mo]) => { setNet(n); setM(mo); setTrip(t => t.by ? t : { ...t, by: soon(nowS(), n.offset) }); }, () => setBroken(true)); void pushKey().then(k => setKey("PushManager" in window ? k : null)); }, []);
  useEffect(start, [start]);
  const change = (f: (t: Trip) => Trip) => { setGoing(null); setTrip(f); }; // a new question ends the old trip
  useEffect(() => { store(GOING, going); }, [going]);
  useEffect(() => { void navigator.serviceWorker?.ready.then(() => setTimeout(saveForLater, 8000)); }, []); // the first answer goes first
  const learned = useRef(Date.now());
  useEffect(() => { store(KEEP, trip); }, [trip]);
  useEffect(() => { const f = () => setView(location.hash), t = setInterval(() => setNow(nowS()), 1000); addEventListener("hashchange", f); return () => { removeEventListener("hashchange", f); clearInterval(t); }; }, []);

  const places = useMemo(() => net ? placesOf(net) : [], [net]), minute = Math.floor(now / 60);
  const by = going ? going.by : net && trip.by ? nextTime(trip.by, minute * 60, net.offset) : 0;
  const plan = useMemo(() => {
    if (!net || !trip.from || !trip.to) return null;
    const from = near(net, trip.from.lat, trip.from.lon, WALK_MOST, 40), to = near(net, trip.to.lat, trip.to.lon, WALK_MOST, 40);
    const ps = pairs(net, from, to, 6), cs = changes(net, from, to, ps.length ? 2 : 3), foot = footSeconds(trip.from.lat, trip.from.lon, trip.to.lat, trip.to.lon);
    return { id: `${trip.from.lat},${trip.from.lon}>${trip.to.lat},${trip.to.lon}`, from, to, ps, cs, all: [...ps, ...cs.flatMap(c => [c.first, c.second])], foot, far: !from.size ? "start" : !to.size ? "end" : "" };
  }, [net, trip.from, trip.to]);

  useEffect(() => { // new times every 20 s while you look, nothing while you don't
    if (!net || !plan?.all.length || !by) return;
    let on = true, first = plan.ps.length > 0 && plan.cs.length > 0, timer: ReturnType<typeof setTimeout> | undefined;
    const go = async () => {
      clearTimeout(timer);
      if (document.hidden) return;
      if (first) { first = false; const quick = await loadBoards(net, plan.ps, by + 7200); if (!on) return; if (quick.got) setNews(old => old?.of === plan.id ? old : { of: plan.id, news: quick }); } // buses that go straight there first: on a weak signal that is the difference between 3 and 13 seconds
      const n = await loadBoards(net, plan.all, by + 7200);
      if (!on) return;
      setNow(nowS()); // the reply may have corrected a wrong clock
      // Two servers can be a few seconds apart. Never let a rider's times step backwards.
      setNews(old => old?.of === plan.id && n.asOf && n.asOf < old.news.asOf && n.asOf > nowS() - 120 && !n.offline ? old : { of: plan.id, news: n });
      if (Date.now() - learned.current > 600000) { learned.current = Date.now(); loadModel().then(setM, () => {}); } // today's corrections
      saveForLater();
      timer = setTimeout(go, (n.offline ? 10000 : 20000) * (0.8 + Math.random() * 0.4));
    };
    void go();
    document.addEventListener("visibilitychange", go); addEventListener("online", go);
    return () => { on = false; clearTimeout(timer); document.removeEventListener("visibilitychange", go); removeEventListener("online", go); };
  }, [net, plan, by]);

  const current = news && plan && news.of === plan.id ? news.news : null, tick = Math.floor(now / 5) * 5, ready = trip.ready * 60, g = going && going.id === plan?.id ? going : null;
  const list = useMemo(() => {
    if (!net || !m || !plan || !current?.got) return null;
    const from = new Map([...plan.from].map(([k, v]) => [k, g ? Math.max(0, g.left + v - tick) : v + ready])); // getting ready is part of getting there; once you've left, only the rest of the walk counts
    return rides(net, m, plan.ps, current.boards, { now: tick, by, want: trip.want, from, to: plan.to }, plan.cs).filter(r => !g?.missed.includes(r.trip));
  }, [net, m, plan, current, tick, by, trip.want, ready, g]);
  const result: Answer | null = list && answer(list, tick);
  let mine: Ride | null = null;
  if (g && list) {
    const best = [...list].sort((a, b) => b.chanceNow - a.chanceNow || a.sureBy - b.sureBy)[0] ?? null;
    mine = g.trip ? list.find(r => r.trip === g.trip && r.then?.route === g.then?.route && r.bus > tick) ?? null : best;
    const at = net!.stops.findIndex(s => s[0] === g.on), reach = g.left + (plan!.from.get(at) ?? 0);
    if (!mine && g.trip && reach > g.bus + 60) mine = best; // it went by before you got to the stop
    if (mine && g.trip && best && best.chanceNow > mine.chanceNow + 0.2) mine = best; // yours is running away from you: say so and show the better one
  }
  useEffect(() => { if (g && mine) { const f = follow(g.id, g.by, g.left, mine, walkOf(mine).off, g.missed); if (f.trip !== g.trip || Math.abs(f.bus - g.bus) > 20 || Math.abs(f.arrive - g.arrive) > 20) setGoing(f); } });
  if (view === "#score") return <><Head /><ScorePage /><Foot /></>;
  function walkOf(r: Ride): Walks { const i = (id: string) => net!.stops.findIndex(s => s[0] === id); return { on: plan!.from.get(i(r.from))!, off: plan!.to.get(i(r.then?.off ?? r.dest))! }; }
  const old = current && current.asOf ? now - current.asOf : 0, tomorrow = net && by && Math.floor((by + net.offset) / 86400) > Math.floor((now + net.offset) / 86400);
  return <><Head /><main className="trip">
    <section className="ask"><h1 className="sr">Your trip</h1>
      <div className="places"><button className="field" disabled={!net} onClick={() => setPicking("from")}><small>From</small><span>{trip.from?.label ?? "Choose a start"}</span></button>
        <button className="field" disabled={!net} onClick={() => setPicking("to")}><small>To</small><span>{trip.to?.label ?? "Choose where you're going"}</span></button>
        <button className="swap" aria-label="Swap start and end" disabled={!trip.from && !trip.to} onClick={() => change(t => ({ ...t, from: t.to, to: t.from }))}><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M6 3v13m0 0-3-3m3 3 3-3M14 17V4m0 0-3 3m3-3 3 3" /></svg></button></div>
      {!g && <div className="when"><label className="field"><small>Be there by{tomorrow ? " (tomorrow)" : ""}</small><input type="time" value={trip.by} onChange={e => e.target.value && change(t => ({ ...t, by: e.target.value }))} /></label>
        <label className="field"><small>How sure</small><select value={trip.want} onChange={e => change(t => ({ ...t, want: +e.target.value }))}><option value={0.95}>19 in 20</option><option value={0.8}>16 in 20</option></select></label>
        <label className="field"><small>Get ready</small><select value={trip.ready} onChange={e => change(t => ({ ...t, ready: +e.target.value }))}>{[0, 2, 5, 10, 15].map(x => <option key={x} value={x}>{x} min</option>)}</select></label></div>}
    </section>
    <div className="out">
      {broken ? <section className="answer wait"><h2>We can't reach our server</h2><p>Check your connection, then try again.</p><button className="main" onClick={start}>Try again</button></section>
        : !net || !m ? <section className="answer wait" role="status"><h2>Loading Calgary's stops…</h2><p>Only slow the first time.</p></section>
        : !plan ? <section className="answer wait"><h2>When should I leave?</h2><p>Choose where you're starting and where you're going. We'll tell you when to leave, and how sure we are.</p></section>
        : plan.far ? <section className="answer wait"><h2>No stop within a 15 minute walk</h2><p>There's nothing near the {plan.far} of your trip. Choose a place in Calgary that's closer to a stop.</p></section>
        : plan.foot < 120 ? <section className="answer wait"><h2>You're already there</h2><p>Your start and end are the same corner. Choose a different one.</p></section>
        : !plan.all.length ? <section className="answer wait"><h2>{plan.foot < 1800 ? `It's a ${mins(plan.foot)} walk` : "This trip needs two changes"}</h2><p>{plan.foot < 1800 ? "No bus goes there directly." : "We plan trips with one change at most. Try a CTrain station near either end."}</p></section>
        : !current ? <section className="answer wait" role="status"><h2>Checking buses…</h2><p>&nbsp;</p></section>
        : !result ? <section className="answer wait"><h2>No bus times right now</h2><p>We can't reach our server. We'll keep trying every 20 seconds.</p></section>
        : g ? <OnTheWay net={net} boards={current.boards} g={g} r={mine} now={now} cityUp={current.asOf > 0} setGoing={setGoing} />
        : <Result net={net} m={m} a={result} trip={trip} by={by} now={now} walkOf={walkOf} warnKey={key} cityUp={current.asOf > 0} onLeave={r => setGoing(follow(plan.id, by, now, r, walkOf(r).off))} />}
      {!g && plan && plan.all.length > 0 && plan.foot >= 120 && plan.foot < 1800 && <p className="note">Or walk the whole way in about {mins(plan.foot)}.</p>}
      {current?.got && <p className={"age" + (current.offline || old > 150 || !current.asOf ? " flag" : "")} role="status">{current.offline ? `You're offline or we are.${current.asOf ? ` Bus times from ${clock(current.asOf, net!.offset)}.` : " Using the printed timetable."}`
        : !current.asOf ? "The city's live data is down, so these are printed timetable times." : old > 150 ? `The city's data is ${mins(old)} old, so we're leaving extra room.` : `City data from ${Math.max(0, Math.round(old / 5) * 5)} seconds ago`}</p>}
    </div>
  </main><Foot />
    {picking && net && <Picker net={net} places={places} title={picking === "from" ? "Where are you starting?" : "Where are you going?"} onClose={() => setPicking(null)} onPick={p => { change(t => ({ ...t, [picking]: p })); setPicking(null); }} />}
  </>;
}
const needsHome = /iPhone|iPad/.test(navigator.userAgent) && !("PushManager" in window); // Apple allows web notifications only there
/** A time you can promise is rounded up to the next minute. Every other time is rounded down. */
const safe = (t: number, o: number) => clock(Math.ceil(t / 60) * 60, o);
const Head = () => <header><a href="#" className="name">Will I Make It?</a><a href="#score">Are we right?</a></header>;
const Foot = () => <footer><p>Times are estimates, and this is not a Calgary Transit app. Contains information licensed under the <a href="https://data.calgary.ca/stories/s/Open-Calgary-Terms-of-Use/u45n-7awa">Open Government Licence – City of Calgary</a>.</p></footer>;

createRoot(document.getElementById("app")!).render(<StrictMode><App /></StrictMode>);
if ("serviceWorker" in navigator) addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => {}));
