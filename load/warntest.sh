#!/bin/bash
# usage: warntest.sh WATCHES MINUTES_LEFT WORKERS KILLS MOOD
cd "$(dirname "$0")/.."; DB=postgres://postgres:local@wimi-db/wimi
docker rm -f wimi-push wimi-w1 wimi-w2 wimi-w3 wimi-w4 >/dev/null 2>&1
docker run -d --rm --name wimi-push --network wimi --network-alias push -v $PWD:/app:ro -e "MOOD=$5" node:24-alpine node /app/load/push.mjs >/dev/null
w(){ docker run -d --rm --name wimi-w$1 --network wimi --cpus 1 -m 256m -v $PWD:/app:ro -e DATABASE_URL=$DB -e LEASE_S=${LEASE:-5} -e LANES=${LANES:-100} node:24-alpine node /app/notifier/worker.ts >/dev/null; }
docker run --rm --network wimi -v $PWD:/app:ro -e DATABASE_URL=$DB node:24-alpine node /app/load/warn.mjs $1 $2 | tee /tmp/wimi-plan
s=$(date +%s); for i in $(seq 1 $3); do w $i; done
q(){ docker exec wimi-db psql -qAt -U postgres wimi -c "$1"; }
k=0; while [ "$(q "select count(*) from outbox where state='due'")" != 0 ] && [ $(( $(date +%s)-s )) -lt 180 ]; do if [ $k -lt $4 ]; then i=$(( RANDOM % $3 + 1 )); docker kill -s KILL wimi-w$i >/dev/null 2>&1 && k=$((k+1)); sleep 0.3; w $i 2>/dev/null; else sleep 0.5; fi; done
echo "kills=$k $(q "select string_agg(state||'='||n,' ') from (select state,count(*) n from outbox group by 1 order by 1) x") | seconds from start of sending: $(q "select round(extract(epoch from max(done_at)-to_timestamp($s))::numeric,1) from outbox") | tries $(q "select sum(attempts) from outbox")"
echo "phones: $(docker exec wimi-db sh -c 'exec 3<>/dev/tcp/push/80' 2>/dev/null; docker run --rm --network wimi node:24-alpine node -e 'fetch("http://push/stats").then(r=>r.text()).then(console.log)')"
q "select 'warnings sent after they stopped being useful: '||count(*) from outbox where state='sent' and done_at>good_until"
docker rm -f wimi-w1 wimi-w2 wimi-w3 wimi-w4 >/dev/null 2>&1; true
