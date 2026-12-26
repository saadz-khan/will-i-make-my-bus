# Will I Make It?

[![check](https://github.com/saadz-khan/willimakeit/actions/workflows/check.yml/badge.svg)](https://github.com/saadz-khan/willimakeit/actions/workflows/check.yml) ![licence: MIT](https://img.shields.io/badge/licence-MIT-informational)

**Tells Calgary bus riders when to leave, and how sure it is.** Bus apps show one time. This one learns how wrong those times usually are, leaves you that much room, and says so when no bus is a safe bet.

![A 48-second film: picking a trip, the answer with its odds, the setup, a server losing power at 20,000 requests a second with 0 failures, and the system growing from 2 to 6 copies under overload](docs/demo.gif)

<sub>The real page with live city data, and real test runs on simulated servers on one laptop, 8 times faster than real. [How the film is made](docs/demo/README.md) · [the counts behind it](load/results/r-demo-2026-12-25.json)</sub>

## Why it's needed

A bus that comes twice an hour is a bad thing to miss by one minute. The city publishes live times, and apps repeat them, but a live time is a guess that moves. Riders who reached the stop exactly when it said would have caught the bus and arrived on time on only **50.9%** of 30,113 replayed rides. You can leave much too early every day, or take a risk nobody has told you about.

<img src="docs/pictures/leave-by.png" width="200" alt="Green screen: leave by 9:44 am, 19 in 20 chance"> <img src="docs/pictures/not-certain.png" width="200" alt="Yellow screen: not certain, 13 in 20 chance, and a later time that is safe to promise"> <img src="docs/pictures/one-change.png" width="200" alt="A trip with one change: one chance covers both buses"> <img src="docs/pictures/on-the-way.png" width="200" alt="After leaving: when your train is due and your chance now">

## What other apps leave out

I read the help pages of Google Maps and Transit, and part of Apple's, on 25 December 2026. None mentions a chance of being on time.

| The gap | What this does instead | How |
|---|---|---|
| One time, with no idea how sure it is | "19 in 20 chance", and a dot for each likely arrival | Learns from recorded buses how wrong each kind of prediction turned out to be |
| "Leave at" doesn't say how much room it leaves | You pick how sure to be. It finds the latest time you can leave | Adds the bus's usual error, your walk and the time you need to get ready |
| Nothing says "this one is a gamble" | A yellow "Not certain", the real odds, and a later time you can keep | If no leaving time reaches your chance, it won't pretend one does |
| A change of bus hides the biggest risk | One chance for the whole trip | Tries 40 likely arrivals of the first bus and checks which second bus you'd catch |
| No record of whether the advice was right | An "Are we right?" page | Replays recorded days, using only what was known at the time |

Those apps cover far more cities, plan longer trips and have maps. Use them to find your way, and this when being late matters. Sources, what they do better, and who had the idea first: [docs/other-apps.md](docs/other-apps.md).

## Does it work?

Measured on 25 December 2026, on simulated servers on one laptop. Raw results are in [`load/results/`](load/results).

| Question | Answer |
|---|---|
| Is "95% sure" true? | **97.6%** on time over 30,113 replayed rides, on real buses recorded after the method was frozen. One holiday morning |
| Is that better than a habit? | About the same as always being 4 minutes early (96.9%). The difference: it says "not certain" on 30% of bus rides, and gives the odds |
| How much traffic? | **60,000** answers a second through a cache, 0 failed. That is about 156,000 people with the page open, each asking for 7.7 stop groups every 20 seconds |
| What if a server loses power at 20,000 requests a second? | All **1,200,000** requests in that minute were answered. The slowest took 1 second. This is the run in the film |
| And if things keep breaking? | An hour with 22 failures: **0** of 3,688,754 answers failed, **0** of 18,316 confirmed warnings lost |
| Does it grow by itself? | Yes, from 2 to 6 copies in about 25 s. With the cache broken and 40,000 requests a second on small copies, **40% to 50%** failed without scaling. With it, 11 of 4.8 million did, and 1 of 2.4 million in the filmed run. Of 250,000 urgent warnings, 33,736 came too late without it and **0** with it |
| On a terrible signal? | First answer in about 14 s at 200 kbit/s with 5% of packets lost, then 2.3 s |

## How it's built

```mermaid
flowchart TB
  city[City of Calgary live bus feed] --> collect[Collector: refuses damaged files]
  collect --> history[(Recorded days)] --> learn[Nightly learning: how wrong were the times?]
  collect --> answers[(One answer file)]
  learn --> answers
  answers --> api[API: answers from memory] --> cdn[Cache] --> phone[Phone: works out your trip]
  answers --> plan[Planner: whose bus moved?] --> db[(Postgres queue)] --> send[Senders] -- your bus is early --> phone
  phone -. warn me .-> db
```

- **Your trip stays on your phone.** The server only hands out times for groups of stops. It learns one bus and one stop, and only if you ask for a warning.
- **More riders cost almost nothing.** Everyone at a stop needs the same answer, so the cache does the work. The API behind it sees about 57 requests a second at most.
- **Warnings survive crashes.** Postgres is the queue. Any copy can die at any moment without losing one.
- **Two complete servers.** If one dies, the other carries on. A small third machine decides which database is in charge.

[Decisions](docs/decisions.md), each with what would change my mind · [Incidents](docs/incidents/README.md), and what each one taught · [Runbook](docs/runbook.md)

## Put it online

It isn't online. [docs/deploy.md](docs/deploy.md) lists every service it needs, what is still missing, and the cost: about **$24** a month to start, and **$113** for two servers with a managed database once people rely on it.

## Run it

You need Docker and Node 24.

```bash
npm ci && npm run build
```

Start the collector. It downloads the city's timetable and live feed, and writes its first answers in under a minute:

```bash
docker run -d --name wimi-recorder -v "$PWD/ingest:/app:ro" -v ~/Developer/willimakeit-data:/data python:3.11-slim python /app/run.py --gtfs /data/live-gtfs/calgary.zip --out /data/live --record /data/history --days /data/model/days
```

Then start everything else and open http://localhost:8088:

```bash
docker compose up
```

Add `--profile monitoring` for the dashboard and alerts at http://localhost:3901.

## Check it

| Command | What it does | Time |
|---|---|---|
| `scripts/check.sh` | All 69 tests, the same ones GitHub runs | 1 min |
| `scripts/prove.sh` | Starts two pretend servers, then tests phones, bad signal, top speed and ten kinds of failure | 20 min |
| `load/soak.sh 60` | Breaks something at random every few minutes | 1 h |
| `load/scale.sh` | Overloads a Kubernetes cluster and watches it grow and shrink. First run `scripts/k8s.sh up`, then `scripts/k8s.sh scaling` | 45 min |
| `scripts/judge.sh` | Replays recorded days and compares the promise with simple habits | 1 min |

| Folder | What's in it |
|---|---|
| `ingest/` | Reads the city feed, refuses damaged files, writes one answer file (Python) |
| `model/` | Learns how wrong predictions are, then checks the promise on buses it never saw |
| `api/`, `notifier/` | Serves answers and saves warnings, then decides who to warn (TypeScript) |
| `shared/plan.ts` | The trip calculation, which runs on the phone |
| `web/` | The page (React). Works offline |
| `deploy/`, `ops/` | Images, cache rules, alerts, dashboard, Kubernetes files |
| `load/`, `tests/` | Load and failure tests with their results, and the tests |

## What isn't proven yet

- The promise is checked on holiday mornings only. It needs ordinary weeks, rush hours and snow.
- Nobody but me has used it, and it has never run on real servers.
- The page passes in the iPhone's browser engine on a Mac. It has not run on an iPhone, and no real phone notification has been sent.
- Scaling was tested on one machine, with a small stand-in ([`ops/scaler.ts`](ops/scaler.ts)) for the usual metrics tools.
- One change of bus at most. 31% of weekday trips between random corners need two.

## Licence

Code: [MIT](LICENSE). Contains information licensed under the [Open Government Licence – City of Calgary](https://data.calgary.ca/stories/s/Open-Calgary-Terms-of-Use/u45n-7awa). Not a Calgary Transit app.
