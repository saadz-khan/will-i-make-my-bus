# Putting it online

**Start with one server, about $24 a month. Once strangers rely on it, move to two servers and a managed database, about $113.** The setup tested here would cost $59, but it switches databases with my own code, and that has one day of testing behind it. The questions still open (a real iPhone, rush hour, snow) don't need a second server to answer.

Nothing here has been deployed. Prices are in US dollars, checked on 25 December 2026.

## What you need

| Service | What it does here | Suggested | One server | As tested | For real riders |
|---|---|---|---|---|---|
| Servers | Run the containers | DigitalOcean, Toronto. 2 processors, 4 GB: $24 each | $24 | $48 | $48 |
| Database | Holds the queue of warnings | Postgres in a container, or DigitalOcean's managed one with a spare: 2 × $30 | $0 | $0 | $60 |
| Small third machine | Decides which database is in charge, runs the alerts | DigitalOcean, 1 GB | | $6 | |
| Cache (CDN) | Answers almost every request, hides the servers | Cloudflare Free | $0 | $0 | $0 |
| Switching between servers | Stops sending riders to a dead one | Cloudflare Load Balancing, "starting at" $5 | | $5 | $5 |
| Phone warnings | Delivered by Apple, Google, Mozilla and Microsoft | Your own key pair, no account needed | $0 | $0 | $0 |
| HTTPS | Phones refuse warnings and offline use without it | Let's Encrypt | $0 | $0 | $0 |
| Alerts | Wake you, and check from outside | Grafana Cloud Free, Healthchecks.io Free | $0 | $0 | $0 |
| Secrets | Database password, warning keys, storage key | A file only the server can read, plus your password manager | $0 | $0 | $0 |
| **Each month** | | | **$24** | **$59** | **$113** |
| Recordings | 0.7 GB a day, can't be recreated | Cloudflare R2 | up to $5 more | up to $5 more | up to $5 more |

Add a web address: a `.app` name was about $8 for the first year, then $14 a year.

- As tested: 2 × $24 + $6 + $5 = **$59**. For real riders: 2 × $24 + $60 + $5 = **$113**, plus database storage.
- Recordings after a year: 0.7 GB × 365 = 256 GB. The first 10 GB are free, and new customers pay $0.0185 per GB from January 2027: 246 × $0.0185 = **$4.55 a month**.
- Memory: every container together used about 1 GB here, including the dashboard. 4 GB leaves room for the nightly learning.

**Check first with a managed database.** Here a warning is confirmed only when both copies have it. Ask whether the service does the same, or a warning saved seconds before a failure could be lost. DigitalOcean is also changing which of its plans may have a spare.

**Why not Kubernetes?** Two plain servers passed every failure test here, and either one could do the whole job alone. The Kubernetes files work too, and they are for the day the cache isn't enough.

## Before the first rider

These are the differences between the simulation and a real server. None is done yet.

1. **Restart by itself.** `compose.yaml` says `restart: "no"`, which suits a laptop. A server needs `unless-stopped`.
2. **Real secrets.** The passwords in `compose.yaml` and `deploy/lab/` are throwaway ones. `node scripts/keys.mjs you@example.com > .env` makes the keys for phone warnings.
3. **HTTPS between Cloudflare and the server.** Our front door speaks plain HTTP on port 8080. It needs a certificate, and a firewall that lets in only Cloudflare.
4. **Count riders, not Cloudflare.** Put [Cloudflare's addresses](https://www.cloudflare.com/ips/) in `set_real_ip_from`, as [`deploy/lab/upstream.conf`](../deploy/lab/upstream.conf) does for the simulated one. Otherwise everyone shares one limit.
5. **A private network for the database.** Traffic to it isn't encrypted.
6. **Nightly learning.** Run `scripts/learn.sh` from a timer at about 4 am, then copy the recordings to R2.
7. **Alerts that reach someone.** The rules exist and are tested, but nothing sends them yet.
8. **Releases.** `deploy/Dockerfile` builds the images. They still need a registry and a one-command way back to the previous version.

## In this order

1. Buy the name and add it to Cloudflare.
2. Create the server. Close every port except SSH from your own address and HTTPS from Cloudflare.
3. Do the list above, start the containers, and wait for `/readyz` to answer 200.
4. Add one Cloudflare cache rule for `/v1/calgary/`, except `/v1/calgary/watches/`: eligible for cache, keep the server's own cache time, ignore the query string. Cloudflare doesn't store JSON without a rule.
5. **Check the 10-second cache before anything else.** Ask for the same stop three times in ten seconds. `cf-cache-status` should say `HIT`. Cloudflare's Free plan won't let you *set* less than two hours, and its pages don't say whether it honours a shorter time sent by the server. If it doesn't, riders would see old times: use a plan or CDN that does.
6. Open it on a real iPhone and a real Android phone. On iPhone, add it to the Home Screen, or warnings can't be switched on. Save one and wait for it to arrive.
7. Turn the server off for ten minutes and check that you are told, and that a phone still shows saved times.
8. Leave it for a week, then read "Are we right?".

For two servers, repeat step 7 with each of them. Riders should notice nothing.

## What could go wrong

| Risk | How you'd notice | What to do |
|---|---|---|
| The CDN keeps answers too long | "City data from ... ago" on the page keeps growing past two minutes | Turn the cache rule off. One API copy handled about 20,000 requests a second here |
| The city changes its file | The `NoLiveCityData` alert | Riders get timetable times, labelled. Fix the reader using a recorded file |
| The city's data is wrong in a new way | The `BusesMissing` alert: riders see far fewer buses than the timetable expects | [Runbook](runbook.md#busesmissing) |
| The promise doesn't hold in snow or rush hour | "Are we right?" falls below 95% | It relearns every night. Until it recovers, say so on the page |

## Sources

DigitalOcean [servers](https://docs.digitalocean.com/products/droplets/details/pricing/) and [Postgres](https://docs.digitalocean.com/products/databases/postgresql/details/pricing/) · Cloudflare [what is cached](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/), [shortest cache times](https://developers.cloudflare.com/cache/how-to/edge-browser-cache-ttl/), [add-on prices](https://www.cloudflare.com/plans/network-cdn.md) and [R2](https://developers.cloudflare.com/r2/pricing/) · [Let's Encrypt](https://letsencrypt.org/about/) · [Grafana Cloud](https://grafana.com/pricing/) · [Healthchecks.io](https://healthchecks.io/pricing/) · [Web notifications on iPhone](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) · `.app` price from [a comparison site](https://domainoffer.net/tld/app/cloudflare), not Cloudflare itself
