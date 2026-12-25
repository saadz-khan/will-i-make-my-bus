#!/bin/bash
# One hour (or MINUTES) of steady riders while something random breaks every 2 to 4 minutes.   Needs scripts/lab.sh up.   usage: soak.sh [minutes] [seed]
cd "$(dirname "$0")/.."; L=scripts/lab.sh; D=${DATA:-$HOME/Developer/willimakeit-data}; O=$D/lab/soak; M=${1:-60}; RANDOM=${2:-25}; mkdir -p $O; chmod 777 $O; : > $O/marks; : > $O/memory
docker rm -f wimi-riders >/dev/null 2>&1; docker run -d --name wimi-riders --network wimilab_lab --ip 10.77.0.30 -v $PWD:/app:ro -v $O:/out node:24-alpine node /app/load/riders.mjs 1000 5 $((M*60+600)) /out/riders.jsonl >/dev/null
node load/watcher.mjs $((M*60+300)) > $O/phone.jsonl 2> $O/phone.err & W=$!
( while :; do docker stats --no-stream --format "$(date +%s) {{.Name}} {{.MemUsage}}" | grep wimilab- >> $O/memory; sleep 60; done ) & S=$!
mark(){ echo "$(date +%s) $*" >> $O/marks; echo "$(date +%H:%M:%S) $*"; }
ready(){ for _ in $(seq 120); do $L who 2>/dev/null | grep -q 'ready 1' && return; sleep 1; done; mark "spare database not ready after 2 minutes"; }
one(){ [ $((RANDOM%2)) = 0 ] && echo a || echo b; }
mark "calm"; sleep 60; END=$(( $(date +%s) + M*60 )); K=0; ALL=(power cable database program collector city cutfiles slowcity watcher deploy cdn sender)
while [ $(date +%s) -lt $END ]; do
  X=$(one); T=$((30+RANDOM%60)); [ $K -lt ${#ALL[@]} ] && F=${ALL[$K]} || F=${ALL[$((RANDOM%${#ALL[@]}))]}; K=$((K+1)) # everything once, then at random
  case $F in
  power) mark "server $X loses power for $T s"; $L off $X; sleep $T; $L on $X >/dev/null ;;
  cable) mark "server $X loses its network for $T s"; $L cut $X; sleep $T; $L join $X ;;
  database) mark "database on $X crashes for $T s"; docker kill wimilab-$X-db-1 >/dev/null; sleep $T; docker start wimilab-$X-db-1 >/dev/null ;;
  program) mark "web program on $X crashes for $T s"; docker kill wimilab-$X-api-1 >/dev/null; sleep $T; docker start wimilab-$X-api-1 >/dev/null ;;
  collector) mark "collector on $X freezes for $T s"; docker pause wimilab-$X-collector-1 >/dev/null; sleep $T; docker unpause wimilab-$X-collector-1 >/dev/null ;;
  city) mark "the city's site is down for $T s"; $L city down >/dev/null; sleep $T; $L city ok >/dev/null ;;
  cutfiles) mark "the city sends half files for $T s"; $L city cut >/dev/null; sleep $T; $L city ok >/dev/null ;;
  slowcity) mark "the city answers slowly for $T s"; $L city slow >/dev/null; sleep $T; $L city ok >/dev/null ;;
  watcher) mark "the watcher machine is off for $T s"; docker kill wimilab-m-1 >/dev/null; sleep $T; docker start wimilab-m-1 >/dev/null ;;
  deploy) mark "new version on both servers"; for x in a b; do docker restart -t 20 wimilab-$x-api-1 wimilab-$x-planner-1 wimilab-$x-sender-1 wimilab-$x-collector-1 >/dev/null; sleep 10; done ;;
  cdn) mark "the CDN forgets everything"; docker exec wimilab-cdn-1 sh -c 'rm -rf /tmp/c/*'; sleep 10 ;;
  sender) mark "warning sender on $X crashes for $T s"; docker kill wimilab-$X-sender-1 >/dev/null; sleep $T; docker start wimilab-$X-sender-1 >/dev/null ;;
  esac
  mark "fixed: $F"; ready; sleep $((60+RANDOM%90))
done
sleep 30; mark "end"; kill $S; docker stop -t 1 wimi-riders >/dev/null; sleep 1; kill $W 2>/dev/null
X=$($L who | sed -n 's/.*machine="\(.\)".*/\1/p'); docker exec -i wimilab-$X-db-1 psql -qAt -h 127.0.0.1 -U postgres wimi -c "select id from watches" | sort > $O/kept; sort $O/riders.jsonl.saved > $O/told
echo "warnings confirmed to riders: $(wc -l < $O/told | tr -d ' '), missing from the database at the end: $(comm -23 $O/told $O/kept | wc -l | tr -d ' ')"
python3 load/lab_report.py $O; python3 load/soak_report.py $O; docker rm -f wimi-riders >/dev/null
