#!/bin/bash
# Does automatic scaling work, and does it help?   Needs scripts/k8s.sh up, then scripts/k8s.sh scaling. Takes about 45 minutes.
cd "$(dirname "$0")/.."; D=${DATA:-$HOME/Developer/willimakeit-data}; export KUBECONFIG=$D/tools/kubeconfig; k="kubectl -n willimakeit"; O=$D/scale; mkdir -p "$O"; T0=$(date +%s)
say(){ printf '%s  %s\n' "$(date +%H:%M:%S)" "$*"; }
copies(){ $k get deploy "$1" -o jsonpath='{.status.readyReplicas}'; }
settle(){ for _ in $(seq 100); do [ "$(copies $1)" = 2 ] && [ "$($k get pods -l app=$1 --no-headers | wc -l | tr -d ' ')" = 2 ] && return; sleep 5; done; say "$1 never went back to 2"; }
hold(){ $k patch hpa $1 --type merge -p "{\"spec\":{\"maxReplicas\":$2}}" >/dev/null; } # 2 = scaling off
watch_copies(){ local last="" s=$(date +%s); while :; do n="$(copies $1)"; [ "$n" != "$last" ] && echo "   $(( $(date +%s)-s )) s: $n ready"; last=$n; sleep 1; done; }
# a pod to send traffic from, and a pretend phone service
$k create configmap scale --from-file=load/gun.mjs --from-file=load/push.mjs --from-file=load/warn.mjs --from-file="$D/stops.json" --dry-run=client -o yaml | $k apply -f - >/dev/null 2>&1
$k apply -f - >/dev/null <<Y
apiVersion: v1
kind: Pod
metadata: { name: gun }
spec: { containers: [{ name: gun, image: "willimakeit-node:dev", command: [sleep, "14400"], envFrom: [{ secretRef: { name: willimakeit } }], volumeMounts: [{ name: g, mountPath: /data }, { name: g, mountPath: /app/load/warn.mjs, subPath: warn.mjs }] }], volumes: [{ name: g, configMap: { name: scale } }] }
---
apiVersion: v1
kind: Pod
metadata: { name: push, labels: { app: push } }
spec: { containers: [{ name: push, image: "willimakeit-node:dev", args: [node, /data/push.mjs], securityContext: { runAsUser: 0 }, volumeMounts: [{ name: g, mountPath: /data }] }], volumes: [{ name: g, configMap: { name: scale } }] }
---
apiVersion: v1
kind: Service
metadata: { name: push }
spec: { selector: { app: push }, ports: [{ port: 80 }] }
Y
$k wait --for=condition=Ready pod/gun pod/push --timeout=90s >/dev/null
gun(){ $k exec gun -- node /data/gun.mjs "{\"host\":\"edge\",\"rate\":$1,\"seconds\":$2,\"conns\":512,\"workers\":4}" | python3 -c "import json,sys;d=json.loads(sys.stdin.read());n=sum(d['codes'].values());ok=d['codes'].get('200',0);print(f\"   asked {d['asked']}/s, finished {d['got']}/s, {n-ok+d['unsent']} failed or unsent of {n+d['unsent']}, half under {d['p50']} ms, slowest 1% over {d['p99']} ms, worst {d['max']} ms\")"; }
cache(){ if [ $1 = off ]; then sed 's/proxy_cache b;/proxy_cache off;/' deploy/edge.conf > "$O/nginx.conf"; $k create configmap edge-nocache --from-file=nginx.conf="$O/nginx.conf" --dry-run=client -o yaml | $k apply -f - >/dev/null
    $k patch deploy edge --type json -p '[{"op":"add","path":"/spec/template/spec/volumes/-","value":{"name":"nocache","configMap":{"name":"edge-nocache"}}},{"op":"add","path":"/spec/template/spec/containers/0/volumeMounts/-","value":{"name":"nocache","mountPath":"/etc/nginx/nginx.conf","subPath":"nginx.conf"}}]' >/dev/null
  else $k apply -k deploy/k8s >/dev/null 2>&1; $k rollout undo deploy/edge >/dev/null 2>&1; fi; $k rollout status deploy/edge --timeout=120s >/dev/null; sleep 15; echo "   cache answers with: $($k exec gun -- node -e 'fetch("http://edge:8080/v1/calgary/groups/7").then(r=>console.log(r.headers.get("x-cache")??"nothing, it is off"))')"; }
api_part(){ settle api
  say "1. Cache working, 20,000 a second for 60 s: scaling should do nothing"; gun 20000 60; echo "   API copies: $(copies api)"
  cache off
  say "2. Cache broken, scaling OFF, ${R:-40000} a second for 45 s"; hold api 2; gun ${R:-40000} 45; sleep 60
  say "3. Cache broken, scaling ON, same traffic for 120 s, one API copy killed after 80 s"; hold api 6; watch_copies api & W=$!; (sleep 80; $k delete $($k get pods -l app=api -o name | head -1) --grace-period=0 --force >/dev/null 2>&1; echo "   (killed one)") & for i in 1 2 3 4; do gun ${R:-40000} 30; done
  say "4. Traffic drops to 2,000 a second: copies should go away without failing anyone"; gun 2000 420; kill $W; wait $W 2>/dev/null; echo "   API copies: $(copies api)"
  cache on; say "cache working again"; }
queue(){ $k exec -i db-0 -- psql -qAt -U postgres wimi -c "$1"; }
burst(){ # how many warnings, minutes until the buses
  $k exec push -- node -e 'fetch("http://localhost/reset")' ; $k exec gun -- node /app/load/warn.mjs $1 $2 | head -1 | python3 -c "import json,sys;d=json.loads(sys.stdin.read());print('   warnings queued:',d['queued']+max(0,d['second_planner_same_moment']))"; local s=$(date +%s); watch_copies warnings & W=$!
  [ "${3:-}" = kill ] && (sleep 25; $k delete $($k get pods -l app=warnings -o name | head -2) --grace-period=0 --force >/dev/null 2>&1; echo "   (killed two)") &
  while [ "$(queue "select count(*) from outbox where state='due'")" != 0 ] && [ $(( $(date +%s)-s )) -lt 400 ]; do sleep 1; done; local took=$(( $(date +%s)-s )); kill $W; wait $W 2>/dev/null
  echo "   finished after ${took} s: $(queue "select string_agg(state||' '||n,', ') from (select state,count(*) n from outbox group by 1 order by 1) x"); phones: $($k exec push -- node -e 'fetch("http://localhost/stats").then(r=>r.json()).then(s=>console.log(s.riders+" riders reached, "+s.repeats+" repeats"))')"; }
small_part(){ # two copies that really can't cope
  settle api; cache off; $k set resources deploy api -c api --limits=cpu=500m,memory=256Mi >/dev/null; $k rollout status deploy/api --timeout=120s >/dev/null; settle api; sleep 60
  say "5. Cache broken and each copy held to half a processor, ${S:-40000} a second, scaling OFF"; hold api 2; gun ${S:-40000} 60; $k get pods -l app=api --no-headers | awk '{print "   copy ready "$2", restarts "$4}'; sleep 60; settle api
  say "6. The same with scaling ON"; hold api 6; watch_copies api & W=$!; for i in 1 2 3 4 5 6; do gun ${S:-40000} 20; done; kill $W; wait $W 2>/dev/null
  $k patch deploy api --type json -p '[{"op":"remove","path":"/spec/template/spec/containers/0/resources/limits/cpu"}]' >/dev/null; $k rollout status deploy/api --timeout=120s >/dev/null; cache on; }
warn_part(){ settle warnings; hold warnings 2; N=${N:-250000}; L=${L:-1.5}
  say "7. $N warnings at once, buses in $L minutes, scaling OFF (2 senders)"; burst $N $L; sleep 5; hold warnings 6
  say "8. The same with scaling ON"; burst $N $L; settle warnings
  say "9. Again, killing two senders in the middle, buses in 10 minutes"; burst $N 10 kill; settle warnings lost_part; }
film_part(){ # the overload test once more, counted second by second, for docs/demo
  settle api; cache off; $k set resources deploy api -c api --limits=cpu=500m,memory=256Mi >/dev/null; $k rollout status deploy/api --timeout=120s >/dev/null; settle api; sleep 60
  shot(){ $k exec gun -- node /data/gun.mjs '{"host":"edge","rate":40000,"seconds":60,"conns":512,"workers":4,"each":true}' > "$O/$1.json"; cut -c1-300 "$O/$1.json"; }
  say "scaling OFF"; hold api 2; shot film-off; sleep 60; settle api
  say "scaling ON"; hold api 6; (last=""; while :; do n="$(copies api)"; [ "$n" != "$last" ] && echo "$(python3 -c 'import time;print(int(time.time()*1000))') $n"; last=$n; sleep 0.5; done) > "$O/film-copies.txt" & W=$!; shot film-on; kill $W; wait $W 2>/dev/null; cat "$O/film-copies.txt"; }
lost_part(){ settle warnings; N=${N:-250000}
  say "10. The numbers disappear while 6 senders run: with no numbers for 7 minutes the autoscaler should hold still, not shrink"; burst $N 10; $k scale deploy/scaler --replicas=0 >/dev/null; sleep 420; echo "   sender copies with no numbers for 7 minutes: $(copies warnings)"
  burst 60000 10; $k scale deploy/scaler --replicas=1 >/dev/null; $k rollout status deploy/scaler >/dev/null; settle warnings; echo "   numbers back, queue empty, sender copies: $(copies warnings)"; }
case ${1:-all} in api) api_part ;; small) small_part ;; warnings) warn_part ;; lost) lost_part ;; film) film_part ;; all) api_part; small_part; warn_part ;; esac 2>&1
echo; $k get events --field-selector reason=SuccessfulRescale -o custom-columns=T:.lastTimestamp,WHAT:.message --sort-by=.lastTimestamp | tail -12
$k delete pod gun push --now >/dev/null 2>&1; say "done in $(( ($(date +%s)-T0)/60 )) minutes"
