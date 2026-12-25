#!/bin/bash
# Breaks the pretend hosting piece by piece under steady riders.   Needs scripts/lab.sh up. Takes about 12 minutes.
cd "$(dirname "$0")/.."; L=scripts/lab.sh; D=${DATA:-$HOME/Developer/willimakeit-data}; mkdir -p $D/lab/out; chmod 777 $D/lab/out; : > $D/lab/out/marks
docker rm -f wimi-riders >/dev/null 2>&1; docker run -d --name wimi-riders --network wimilab_lab --ip 10.77.0.30 -v $PWD:/app:ro -v $D/lab/out:/out node:24-alpine node /app/load/riders.mjs 2000 20 ${SECONDS_:-900} /out/riders.jsonl >/dev/null
mark(){ echo "$(date +%s) $*" >> $D/lab/out/marks; echo "$(date +%H:%M:%S) $*"; }
ready(){ for _ in $(seq 90); do $L who 2>/dev/null | grep -q 'ready 1' && return; sleep 1; done; echo "   spare NOT ready"; }
lead(){ $L who | sed -n 's/.*machine="\(.\)".*/\1/p'; }
other(){ [ "$1" = a ] && echo b || echo a; }
sleep 5; ready; sleep 3
mark "nothing broken"; sleep 40
X=$(lead); mark "power cut to server $X, whose database is in charge"; $L off $X; sleep 45; mark "server $X switched back on"; $L on $X; ready; sleep 15
X=$(lead); mark "network cable pulled from server $X, whose database is in charge"; $L cut $X; sleep 45; mark "cable back in"; $L join $X; ready; sleep 15
mark "new version: both servers' programs restarted one by one"; for x in a b; do docker restart -t 20 wimilab-$x-api-1 >/dev/null; sleep 4; docker restart -t 20 wimilab-$x-front-1 >/dev/null; sleep 3; docker restart -t 20 wimilab-$x-planner-1 wimilab-$x-sender-1 wimilab-$x-collector-1 >/dev/null; sleep 8; done
mark "server A's collector freezes"; docker pause wimilab-a-collector-1 >/dev/null; sleep 100; docker unpause wimilab-a-collector-1 >/dev/null; mark "unfrozen"; sleep 15
mark "the city's site is down"; $L city down >/dev/null; sleep 60; mark "the city sends files cut in half"; $L city cut >/dev/null; sleep 60; $L city ok >/dev/null; mark "city back"; sleep 20
mark "the watcher machine is off"; docker kill wimilab-m-1 wimilab-m-prometheus-1 >/dev/null; sleep 30; docker start wimilab-m-1 wimilab-m-prometheus-1 >/dev/null; mark "watcher back"; ready; sleep 5
X=$(lead); mark "database program alone crashes on server $X"; docker kill wimilab-$X-db-1 >/dev/null; sleep 35; docker start wimilab-$X-db-1 >/dev/null; mark "started again"; ready; sleep 10
mark "BOTH servers lose power"; $L off a; $L off b; sleep 30; mark "both switched back on"; $L on a; $L on b; ready; sleep 25; mark "end"
docker stop -t 1 wimi-riders >/dev/null; sleep 1
X=$(lead); docker exec -i wimilab-$X-db-1 psql -qAt -h 127.0.0.1 -U postgres wimi -c "select id from watches" | sort > $D/lab/out/kept; sort $D/lab/out/riders.jsonl.saved > $D/lab/out/told
echo "warnings confirmed to riders: $(wc -l < $D/lab/out/told | tr -d ' '), missing from the database at the end: $(comm -23 $D/lab/out/told $D/lab/out/kept | wc -l | tr -d ' ')"
python3 load/lab_report.py $D/lab/out; docker rm -f wimi-riders >/dev/null
