#!/bin/bash
# Breaks a throwaway copy of the system and records when each alert really fires. Takes about 25 minutes. Never touches the live copy.
cd "$(dirname "$0")/.."; D=${DATA:-$HOME/Developer/willimakeit-data}
c(){ ANSWERS=alerts PORT=8089 PROM_PORT=9092 docker compose -p wimialerts --profile monitoring "$@" 2>&1 | tail -1; }
say(){ echo "$(date +%H:%M:%S) $*"; }
firing(){ curl -s localhost:9092/api/v1/alerts | python3 -c 'import json,sys;print(" ".join(sorted(a["labels"]["alertname"] for a in json.load(sys.stdin)["data"]["alerts"] if a["state"]=="firing")) or "none")'; }
wait_for(){ local s=$(date +%s); while [ $(( $(date +%s)-s )) -lt $2 ]; do case " $(firing) " in *" $1 "*) say "  $1 fired after $(( $(date +%s)-s )) s"; return;; esac; sleep 3; done; say "  $1 DID NOT FIRE in $2 s"; }
quiet(){ local s=$(date +%s); while [ "$(firing)" != none ] && [ $(( $(date +%s)-s )) -lt 700 ]; do sleep 5; done; say "  quiet again after $(( $(date +%s)-s )) s (now: $(firing))"; }
feed(){ while true; do cp $D/live/boards.bin $D/alerts/.b && mv $D/alerts/.b $D/alerts/boards.bin; sleep 5; done; }
traffic(){ docker run --rm --name wimi-alert-load --network wimialerts_default -v $PWD:/app:ro -v $D:/data:ro node:24-alpine node /app/load/gun.mjs "$1" >/dev/null; }
mkdir -p $D/alerts; cp $D/live/* $D/alerts/; feed & F=$!; trap 'kill $F 2>/dev/null' EXIT
c up -d --pull never --force-recreate prometheus edge api1 api2 planner sender; sleep 60; say "all healthy: $(firing)"
say "1. sender stopped"; c stop sender; wait_for WarningsLate 300; c start sender; quiet
say "2. both API copies killed"; c kill api1 api2; wait_for ApiDown 200; c up -d api1 api2; quiet
say "3. collector stopped, and the cache bypassed at 300 requests a second"; kill $F; traffic '{"host":"api1","rate":300,"seconds":660,"conns":16,"workers":1}' & wait_for AnswersStoppedUpdating 300; wait_for NoLiveCityData 600; wait_for CacheNotWorking 600; say "  firing together: $(firing)"
docker kill wimi-alert-load >/dev/null 2>&1; feed & F=$!; quiet
say "4. answers missing after a restart: errors"; kill $F; rm -f $D/alerts/boards.bin; c restart api1 api2; sleep 5; traffic '{"host":"edge","rate":20,"seconds":420,"conns":8,"workers":1}' & wait_for ApiErrorBudgetBurning 420; say "  firing: $(firing)"
docker kill wimi-alert-load >/dev/null 2>&1; feed & F=$!; quiet
say done; c down -v
