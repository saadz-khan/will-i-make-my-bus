<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/banner-dark.png">
  <img src="docs/brand/banner-light.png" alt="Will I Make It? Know when to leave for your bus, and how sure it is. Two phones: a green 'Leave by 5:32 pm, 19 in 20 chance' and a yellow 'Not certain, go now, 15 in 20 chance'.">
</picture>

A phone page that tells Calgary bus riders when to leave, and how likely they are to be on time.<br>
A software engineering project by [Saad Zafar Khan](https://saadz-khan.github.io): from city data to phone, load-tested and documented.

**[Watch it](#watch-it)** · **[Results](#results)** · **[Design](#how-it-works)** · **[Tech stack](#tech-stack)** · **[Skills](#what-this-project-shows)** · **[Run it](#run-it)**

[![check](https://github.com/saadz-khan/will-i-make-my-bus/actions/workflows/check.yml/badge.svg)](https://github.com/saadz-khan/will-i-make-my-bus/actions/workflows/check.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-0b6047?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-0b6047?logo=react&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-0b6047?logo=nodedotjs&logoColor=white)
![Python](https://img.shields.io/badge/Python-0b6047?logo=python&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-0b6047?logo=postgresql&logoColor=white)
![nginx](https://img.shields.io/badge/nginx-0b6047?logo=nginx&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-0b6047?logo=docker&logoColor=white)
![Kubernetes](https://img.shields.io/badge/Kubernetes-0b6047?logo=kubernetes&logoColor=white)
![Prometheus](https://img.shields.io/badge/Prometheus-0b6047?logo=prometheus&logoColor=white)
![Grafana](https://img.shields.io/badge/Grafana-0b6047?logo=grafana&logoColor=white)

</div>

## The short version

- **The problem.** Bus apps show one time, and that time is a guess. Riders who reached the stop exactly when the city's live time said would have been on time for only **51.8%** of 112,980 real rides.
- **What it does.** It learns how wrong those times usually are, then tells you the latest moment you can leave and still be 95% sure. When no bus is a safe bet, it says so and gives you the odds.
- **Why it was hard.** The city's data is late, sometimes cut off, and sometimes wrong. Everyone asks at once at 5 pm. And a warning that arrives after the bus is useless.

<table>
<tr>
<td align="center" width="25%"><h3>97.5%</h3>on time when it said 95% sure, over 112,980 real bus rides</td>
<td align="center" width="25%"><h3>60,000</h3>requests a second, 0 failed</td>
<td align="center" width="25%"><h3>0 of 1.2 million</h3>requests failed while a server lost power</td>
<td align="center" width="25%"><h3>2 → 6 copies</h3>in about 25 seconds, by itself, when overloaded</td>
</tr>
</table>

<sub>Real Calgary bus data. Load and failures on simulated servers on one laptop, 25 December 2026. It isn't online yet.</sub>

## Watch it

![A 48-second film: picking a trip, the answer with its odds, the setup, a server losing power at 20,000 requests a second with 0 failures, and the system growing from 2 to 6 copies under overload](docs/demo.gif)

<sub>The real page and real test runs. The load scenes play 8 times faster than real. [How the film is made](docs/demo/README.md)</sub>

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/design-dark.png">
  <img src="docs/brand/design-light.png" alt="Three separate paths. Bus times: collector in Python, answer file in 512 groups, two API copies in TypeScript, cache, phone page in React. Warnings: request, PostgreSQL queue on two servers, planner, 2 to 6 senders, phone push. Learning: recorded days, learn in Python, judge in TypeScript, error curves used by the phone. Docker and Kubernetes run it, Prometheus and Grafana watch it, GitHub Actions tests every push.">
</picture>

Five decisions carry most of the design:

| The question | What I chose | What it bought |
|---|---|---|
| How do you serve a whole city at rush hour? | Work out every answer once, in 512 fixed groups, and let a cache copy them | 60,000 requests a second reach the servers as 51 |
| Where is the trip worked out? | On the phone | The server never learns your address, your destination or your deadline |
| How do you never lose a warning? | PostgreSQL is the queue. A warning is confirmed only when both servers have it | 0 of 18,316 confirmed warnings lost in an hour with 22 failures |
| What if a server dies? | Two complete servers, and a small third machine that decides which database is in charge | The other server takes over by itself in about 10 seconds |
| What if the data is bad? | Refuse damaged files, keep the last good answer, and always show its age | Bad data makes answers older, never broken |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/traffic-dark.png">
  <img src="docs/brand/traffic-light.png" alt="60,000 requests a second from phones, 51 a second reach the servers, 0 reach the database. Measured for 20 seconds on simulated servers: 1,200,000 answers, 0 failed, 99% within 0.3 ms.">
</picture>

**Go deeper:** [design walkthrough](docs/design.md) · [18 decisions, each with what would change my mind](docs/decisions.md) · [14 incidents and what each one taught](docs/incidents/README.md) · [runbook](docs/runbook.md) · [what it costs to put online](docs/deploy.md)

## Results

| Question | Answer |
|---|---|
| Is "95% sure" true? | **97.5%** on time over 112,980 bus rides on 25 December, and **96.1%** over 1,450 trips with a change of bus. The method was frozen before those buses ran |
| Is that better than a habit? | On average it is close to always being 4 minutes early (96.7%). The difference: it says "not certain" on 31.4% of rides and gives the odds. A habit never warns you |
| How much traffic? | **60,000** requests a second, 0 failed. That is about 156,000 people with the page open |
| What if a server loses power? | At 20,000 requests a second, all **1,200,000** were answered. The slowest took 1 second |
| What if things keep breaking? | An hour with 22 failures: **0** of 3,688,754 answers failed |
| Does it grow by itself? | With the cache broken and 40,000 requests a second on small copies, 40% to 50% failed without scaling. With it, 11 of 4.8 million did |
| Are urgent warnings in time? | Of 250,000 at once, 33,736 came too late without scaling and **0** with it |
| On a terrible signal? | First answer in about 14 seconds at 200 kbit/s with 5% of data lost, then 2.3 seconds. It also works offline |

Raw output of every run is in [`load/results/`](load/results).

## Tech stack

| Part | Built with | Why |
|---|---|---|
| Phone page | React, TypeScript, esbuild, service worker | 76 KB compressed, so it opens on a weak signal. Works offline |
| API and warnings | Node.js 24, TypeScript, no framework | One language from server to phone. The same trip sums can be tested in both |
| Collector and learning | Python, standard library only | Reads a city file in under a second. Nothing to patch |
| Database and queue | PostgreSQL 17, copied to a second server | One system to run instead of two. A warning and its state change together or not at all |
| Cache | nginx here, a CDN when online | Same rules in both |
| Running it | Docker Compose, Kubernetes with autoscaling | Compose for two servers, Kubernetes for the day the cache isn't enough |
| Watching it | Prometheus, Grafana, 9 tested alerts | Each alert points to a page that says what to do |
| Testing it | Node and Python tests, Playwright, axe, my own load tester | 77 tests on every push through GitHub Actions |

Only three packages reach riders or servers: `react`, `react-dom` and `pg`.

## What this project shows

| Skill | What I did here | See for yourself |
|---|---|---|
| System design | Turned "a whole city asks at once" into about 57 requests a second, whatever the traffic | [Design](docs/design.md), [`api/server.ts`](api/server.ts) |
| Distributed systems | A crash-safe queue, database switch-over, and a referee so two servers never both think they're in charge | [`notifier/worker.ts`](notifier/worker.ts), [`referee.ts`](deploy/lab/referee.ts) |
| Performance | Found the limits by load testing, then removed them. Wrote the load tester too | [`load/gun.mjs`](load/gun.mjs), [results](load/results) |
| Reliability | Ten kinds of failure on purpose, then a random hour of them | [`scripts/prove.sh`](scripts/prove.sh), [`load/soak.sh`](load/soak.sh) |
| Operations | Metrics, alerts, a dashboard, a runbook and honest incident notes | [Alerts](deploy/monitoring/alerts.yml), [incidents](docs/incidents/README.md) |
| Cloud and delivery | Containers, Kubernetes scaling, tests on every push, a priced plan for going online | [`deploy/`](deploy), [deployment guide](docs/deploy.md) |
| Data engineering | Live data every 30 seconds, damaged files refused, wrong dates corrected | [`ingest/`](ingest) |
| Applied statistics | Measured error curves, a frozen method, and a promise checked on buses it had never seen | [`shared/plan.ts`](shared/plan.ts), [`model/`](model) |
| Front end | Clear on a small phone, by keyboard, in the dark and with no signal | [`web/src/app.tsx`](web/src/app.tsx), [tests](tests/phone.e2e.ts) |
| Security and privacy | No accounts. The server learns one bus and one stop, and only if you ask for a warning. Limits on every write, read-only containers | [`api/watches.ts`](api/watches.ts) |

**Short on time?** One minute: the film. Ten minutes: the [design walkthrough](docs/design.md). Half an hour: read [`shared/plan.ts`](shared/plan.ts), [`notifier/worker.ts`](notifier/worker.ts) and the [incidents](docs/incidents/README.md).

## The gap it fills

I read the help pages of Google Maps and Transit, and part of Apple's, on 25 December 2026. None mentions a chance of being on time.

| What's missing | What this does |
|---|---|
| One time, with no idea how sure it is | "19 in 20 chance", and a dot for each likely arrival |
| "Leave at" doesn't say how much room it leaves you | You pick how sure to be, and it finds the latest time you can leave |
| Nothing says "this one is a gamble" | A yellow "Not certain", the real odds, and a later time you can promise when there is one |
| A change of bus hides the biggest risk | One chance for the whole trip |
| No record of whether the advice was right | An "Are we right?" page that replays recorded days |

And next to popular open-source transit projects:

| Project | Stars | What it's for | What this adds |
|---|---|---|---|
| [OpenTripPlanner](https://github.com/opentripplanner/OpenTripPlanner) | 2,800 | Planning trips across whole regions | How sure you can be of making one |
| [Transitous](https://github.com/public-transport/transitous) | 794 | Free worldwide routing, run by volunteers | A leaving time built from measured errors |
| [MOTIS](https://github.com/motis-project/motis) | 664 | A fast trip-planning engine | City buses, on a phone, with the promise checked |
| [OneBusAway for Android](https://github.com/OneBusAway/onebusaway-android) | 587 | Live arrivals at your stop | A chance beside each time |

They do far more than this does, in far more places. They tell you how to get there. This tells you when you must leave. The idea of showing the odds isn't new either: [sources, and who had it first](docs/other-apps.md).

<p align="center">
<img src="docs/pictures/leave-by.png" width="195" alt="Green screen: leave by 5:32 pm, 19 in 20 chance"> <img src="docs/pictures/not-certain.png" width="195" alt="Yellow screen: not certain, go now, 15 in 20 chance"> <img src="docs/pictures/one-change.png" width="195" alt="A trip with one change: one chance covers both buses"> <img src="docs/pictures/on-the-way.png" width="195" alt="After leaving: when your ride is due and your chance now">
</p>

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

<details>
<summary><b>Check every claim yourself</b></summary>

| Command | What it does | Time |
|---|---|---|
| `scripts/check.sh` | All 77 tests, the same ones GitHub runs | 1 min |
| `scripts/prove.sh` | Starts two pretend servers, then tests phones, bad signal, top speed and ten kinds of failure | 20 min |
| `load/soak.sh 60` | Breaks something at random every few minutes | 1 h |
| `load/scale.sh` | Overloads a Kubernetes cluster and watches it grow and shrink. First run `scripts/k8s.sh up`, then `scripts/k8s.sh scaling` | 45 min |
| `scripts/judge.sh` | Replays days you recorded and compares the promise with simple habits | 5 min |
| `scripts/weekdays.sh` | Does the same with the [weekdays recorded here](docs/weekday-test.md), from 4 January 2027 | A few min a day |

</details>

<details>
<summary><b>What's in each folder</b></summary>

| Folder | What's in it |
|---|---|
| `ingest/` | Reads and records the city feed, refuses damaged files, writes one answer file (Python) |
| `model/` | Learns how wrong predictions are, then checks the promise on buses it never saw |
| `api/`, `notifier/` | Serves answers and saves warnings, then decides who to warn (TypeScript) |
| `shared/plan.ts` | The trip calculation, which runs on the phone |
| `web/` | The page (React). Works offline |
| `deploy/`, `ops/` | Images, cache rules, alerts, dashboard, Kubernetes files |
| `load/`, `tests/` | Load and failure tests with their results, and the tests |
| `docs/` | Design, decisions, incidents, runbook, deployment, and the pictures on this page |

</details>

## What isn't proven yet

- The promise is checked on one holiday, from 6:36 am to 7:11 pm. A [test on ten ordinary weekdays](docs/weekday-test.md) starts on 4 January 2027. Its rules were written first, and the result goes here whatever it is. Evening rides rely on a correction to the city's dates that I made that same evening ([incident 14](docs/incidents/README.md)).
- Nobody but me has used it, and it has never run on real servers.
- The page passes in the iPhone's browser engine on a Mac. It has not run on an iPhone, and no real phone notification has been sent.
- Scaling was tested on one machine, with a small stand-in ([`ops/scaler.ts`](ops/scaler.ts)) for the usual metrics tools.
- One change of bus at most. 31% of weekday trips between random corners need two.

## Who made it, and licence

[Saad Zafar Khan](https://saadz-khan.github.io), software engineer · [GitHub](https://github.com/saadz-khan) · [LinkedIn](https://www.linkedin.com/in/saadkhan-mldev/)

Code: [MIT](LICENSE). Contains information licensed under the [Open Government Licence – City of Calgary](https://data.calgary.ca/stories/s/Open-Calgary-Terms-of-Use/u45n-7awa). Not a Calgary Transit app.
