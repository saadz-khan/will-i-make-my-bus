# Decisions

Each says what would change my mind.

1. **Work out every answer once and cache it.** Everyone at a stop needs the same times. *Changes if* answers become personal on our side.
2. **512 fixed groups, not one address per stop.** Nothing to make up, so junk can't skip the cache. Timetables use 7 weekday names for the same reason. *Changes if* a city has over 50,000 stops.
3. **The trip is worked out on the phone.** The server never learns where you are, where you're going or when. It also costs us nothing per rider. *Changes if* planning needs more data than a phone should download.
4. **Learn how wrong the city is; don't predict buses ourselves.** The phone uses measured errors by minutes ahead and by the bus's situation (waiting to start, on time, late, ahead). Every 10 minutes the curves are stretched if today is worse than past days. This is simple, checkable, and needs no training hardware. *Changes if* four ordinary weeks miss the promise by over 2 points.
5. **Missing the bus and arriving late are added, not multiplied.** That is slightly pessimistic, and never flatters us when the two are linked.
6. **Under 50% we don't say "go".** We name a time you can keep.
7. **Postgres is the queue.** One database handles about 1,300 warnings a second per sender. *Changes if* we need over 5,000 a second for long periods.
8. **Two plain machines at launch, no Kubernetes.** About 57 requests a second doesn't need it. `deploy/k8s` is tested on a one-node cluster, including automatic scaling. It shares one disk, so all pods must be on one node; more nodes need shared storage or a collector beside each API copy.
9. **No backup of Postgres.** Warnings expire in hours. Recordings are what must be kept.
10. **One small package on the server (`pg`) and React on the phone.** The page's script is 72 KB compressed; the build fails above 80 KB.
11. **Each server is complete, and a small third machine is the referee.** Two machines can't tell "the other is dead" from "the cable is out", so a third one decides which database is in charge. The one that loses contact stops accepting warnings. *Changes if* we pay for hosting: then use a managed database or Patroni. The referee and its helper here are under 100 lines, written to learn from and to test with, not to run a company on.
12. **A warning is confirmed only when both databases have it.** That is why none were lost when a server died. The price: while a server is failing, saving stops for about 10 seconds. The phone tries four times to cover that.
13. **A server whose collector is stuck borrows the other server's answers.** Old times are worse than borrowed ones.
14. **One change of bus at most.** The chance covers the change: for 40 possible arrival times of the first bus, which second bus would you still catch? A change must save five minutes to beat a direct bus. *Changes if* riders ask for two: on a weekday, 31% of trips between random corners need them.
15. **A slow download is never cancelled.** The phone shows what it has, says how old it is, and lets the download finish.
16. **Senders scale on the queue, the API on its processor.** Senders mostly wait for the phone companies, so their processors stay quiet however long the queue is. 10,000 waiting warnings each is about 8 seconds of work. *Changes if* a phone company slows us down: more senders would then make it worse.
17. **The cache, not more copies, is the plan for growth.** Scaling the API only matters if the cache breaks. It needs 15 to 30 seconds to act, so two copies always run with room to spare.
18. **The scaling test brings its own numbers.** `ops/scaler.ts` reads the same Kubernetes figures as metrics-server and counts the queue as KEDA would. It exists so the test needs nothing extra. *On a real cluster,* install those two instead: they are maintained, and the scaling rules stay the same.
