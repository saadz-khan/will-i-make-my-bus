# Runbook

**What we promise riders:** 99.5% of bus-time requests answered over 30 days, which allows 3 h 36 min of failure a month (0.5% of 720 h). Old or timetable answers that say so count as answered. Silence doesn't.

First look, always: `docker compose ps`, then `docker compose logs --tail 50 <service>`.

## ApiDown
Riders see old answers for up to 10 minutes, then their phone falls back to the timetable it kept. New riders get nothing.
1. `docker compose ps`. Did both stop together? Look at the last lines of each log, then `docker compose up -d api1 api2`.
2. After a release: put the previous image back.

## ApiCopyDown
Riders notice nothing. Restart it the same day: there is no spare until you do.

## TimetableRunningOut
The collector checks for a new timetable every midnight. Look for `timetable check failed` in its log. Without a new file, times the city hasn't made live vanish on the last day.

## AnswersStoppedUpdating
Riders see older times with a wider margin, then the timetable after 5 minutes.
1. Is the collector running? `docker logs --tail 5 wimi-recorder`. Restart it if not. A restart loses nothing.
2. "Old time zone rules": the image has old Alberta rules. Update the image. Don't bypass the check, or every time will be an hour off.
3. Disk full? `df -h`. Recordings grow by about 0.7 GB a day.

## BusesMissing
Riders are told "no bus" for buses that are running. Worse than old times, because nothing on the page looks wrong.
1. `showing` in the collector log is the share of the timetable riders can see. Below 0.7 is this alert.
2. Compare one trip in the city's file with the timetable. On 25 December the city stamped evening buses with tomorrow's date. `feed.right_day` corrects that one mistake; this could be another.
3. If you can't tell quickly, restart the collector with its feed address blocked: riders get the printed timetable, which is right far more often.

## NoLiveCityData
Usually the city, not us. Nothing is broken for riders: they see timetable times, labelled.
1. Look for `fetch failed` or `unreadable` in the collector log.
2. If the city's file opens in a browser and ours fails, its format changed. Keep a copy and compare it with a recorded one.

## ApiErrorBudgetBurning
1. One copy or both? Check `/readyz` on each. Restart the bad one: the edge stops using it within 2 seconds.
2. 503 "Starting up" on both means the answer file is missing. Go to AnswersStoppedUpdating.
3. Started right after a release? Put the previous image back first, find out why second.

## CacheNotWorking
Riders are fine for now: one copy handles about 20,000 a second.
1. Response headers should say `cache-control: public, max-age=10`. If they gained `s-maxage` or `must-revalidate`, undo that change.
2. At the CDN, check that the rule for `/v1/calgary/` is on and ignores the query string.

## WarningsLate
1. `planner_idle_seconds` high: the planner is stuck, or the database is down. A quiet city does not cause this.
2. Only `oldest_unsent_warning_seconds` high: start another sender, `docker compose up -d --scale sender=3`. Copies can't clash. On Kubernetes this happens by itself, up to 6. Check with `kubectl -n willimakeit get hpa`. `<unknown>` there means the autoscaler has no numbers. It then keeps the copies it has (tested).
3. Database down: bus times still work. Warnings resume by themselves, and late ones are dropped, not sent.

## A server dies (two-server setup)
Bus times: nothing to do. Warnings can't be saved for about 10 seconds, then the other server takes over by itself.
1. `scripts/lab.sh who` (or the referee's `/metrics`): `database_spare_ready` must return to 1 after the server is back. Until then there is no spare.
2. If it stays 0 for 5 minutes, read the log of that server's `db`. It normally copies everything again by itself.
3. Never start both databases as leader by hand. If the referee is off, leave things as they are: riders aren't affected.

## Backups
- **Recordings and `model/days/`:** copy these off the machine daily. They can't be recreated.
- **Postgres:** not backed up on purpose. A warning is useless within hours, and restoring old ones could wake people for buses that have left.
