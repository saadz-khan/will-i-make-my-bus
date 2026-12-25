#!/bin/bash
# Break one thing at a time under 5,000 requests a second and count failed answers.
cd "$(dirname "$0")/.."; D=${DATA:-$HOME/Developer/willimakeit-data}
api(){ docker run -d --rm --name wimi-api$1 --network wimi --network-alias api$1 --cpus 1 -m 256m -v $PWD:/app:ro -v $D:/data:ro -e DATABASE_URL=postgres://postgres:local@wimi-db/wimi -e PUSH_HOSTS=push -e PUSH_INSECURE=1 node:24-alpine node /app/api/server.ts >/dev/null; }
shoot(){ load/run.sh "{\"name\":\"$1\",\"host\":\"${3:-edge}\",\"rate\":5000,\"seconds\":$2,\"conns\":256,\"workers\":5}" | python3 -c "import json,sys;d=json.loads(sys.stdin.read());n=sum(d['codes'].values());ok=d['codes'].get('200',0);print(d['name'],'| answered',ok,'of',n,'| failed',n-ok,'| p99',d['p99'],'ms | max',d['max'],'ms |',d['codes'],d['cache'])"; }
meta(){ docker exec wimi-edge curl -s -m 2 http://$1:8080/metrics; echo; }
echo "1. one API copy killed at 5 s"; (sleep 6; docker kill wimi-api1 >/dev/null) & shoot kill-one 15; wait; api 1; sleep 2
echo "2. planned update: each copy replaced in turn"; (sleep 5; for i in 1 2; do docker stop -t 20 wimi-api$i >/dev/null; api $i; sleep 3; done) & shoot update 25; wait
echo "3. BOTH API copies killed for 15 s"; (sleep 6; docker kill wimi-api1 wimi-api2 >/dev/null; sleep 15; api 1; api 2) & shoot kill-both 30; wait; sleep 3
echo "4. collector killed; answers keep coming, age is visible"; docker kill wimi-ingest >/dev/null; shoot no-collector 10; meta api1 | grep '^boards_built_age'
echo "5. half-written answer file put in place"; cp $D/snap/boards.bin $D/snap/keep; head -c 900000 $D/snap/keep > $D/snap/.half; mv $D/snap/.half $D/snap/boards.bin; sleep 2; shoot bad-file 8; meta api1 | grep '^boards_rejected_total'; mv $D/snap/keep $D/snap/boards.bin; sleep 2
echo "6. API copy started with NO answers yet must not take traffic"; mv $D/snap/boards.bin $D/snap/keep; docker kill wimi-api1 >/dev/null; sleep 1; api 1; sleep 2; docker exec wimi-edge curl -s -o /dev/null -w 'readyz %{http_code}\n' http://api1:8080/readyz; shoot cold-copy 8; mv $D/snap/keep $D/snap/boards.bin; sleep 2; docker exec wimi-edge curl -s -o /dev/null -w 'readyz %{http_code}\n' http://api1:8080/readyz
echo "7. database paused, then killed; bus times must not notice"; docker pause wimi-db >/dev/null; W='{"trip":"76205432","stop":"4341","told":'$(( $(date +%s)+600 ))',"push":"http://push/x"}'
for k in 1 2; do docker exec wimi-edge curl -s -m 9 -o /dev/null -w "   save a warning: %{http_code} in %{time_total}s\n" -X PUT -d "$W" http://edge:8080/v1/calgary/watches/11111111-1111-4111-8111-11111111111$k; done; shoot db-paused 8; docker unpause wimi-db >/dev/null; sleep 1
docker exec wimi-edge curl -s -m 9 -w "   after recovery: %{http_code}\n" -X PUT -d "$W" http://edge:8080/v1/calgary/watches/11111111-1111-4111-8111-111111111111
docker exec wimi-edge curl -s -m 9 -w "   same request again: %{http_code}\n" -X PUT -d "$W" http://edge:8080/v1/calgary/watches/11111111-1111-4111-8111-111111111111
docker exec wimi-edge curl -s -m 9 -w " <- internal address refused: %{http_code}\n" -X PUT -d "${W/push\/x/169.254.169.254/x}" http://edge:8080/v1/calgary/watches/11111111-1111-4111-8111-111111111112
docker exec wimi-db psql -qAt -U postgres wimi -c "select 'rows saved: '||count(*) from watches"
