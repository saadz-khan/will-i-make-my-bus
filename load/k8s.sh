#!/bin/bash
# Breaks the Kubernetes copy one thing at a time under 5,000 requests a second and counts failed answers. Needs scripts/k8s.sh up.
cd "$(dirname "$0")/.."; D=${DATA:-$HOME/Developer/willimakeit-data}; export KUBECONFIG=$D/tools/kubeconfig; k="kubectl -n willimakeit"
$k delete pod gun --ignore-not-found --now >/dev/null; $k create configmap gun --from-file=load/gun.mjs --from-file=$D/stops.json --dry-run=client -o yaml | $k apply -f - >/dev/null 2>&1
$k apply -f - >/dev/null <<Y
apiVersion: v1
kind: Pod
metadata: { name: gun }
spec: { containers: [{ name: gun, image: "willimakeit-node:dev", command: [sleep, "7200"], volumeMounts: [{ name: g, mountPath: /data }] }], volumes: [{ name: g, configMap: { name: gun } }] }
Y
$k wait --for=condition=Ready pod/gun --timeout=60s >/dev/null
shoot(){ $k exec gun -- node /data/gun.mjs "{\"host\":\"edge\",\"rate\":${3:-5000},\"seconds\":$2,\"conns\":256,\"workers\":4}" | python3 -c "import json,sys;d=json.loads(sys.stdin.read());n=sum(d['codes'].values());ok=d['codes'].get('200',0);print('$1 | answered',ok,'of',n,'| failed',n-ok,'| p99',d['p99'],'ms | max',d['max'],'ms |',d['codes'])"; }
one(){ $k get pods -l app=$1 -o name | head -1; }
settle(){ $k rollout status deploy/api deploy/edge deploy/warnings --timeout=120s >/dev/null 2>&1; sleep 3; }
shoot warm-up 5 1000; shoot steady 15; shoot fast 15 20000
echo "1. one API copy killed without warning"; (sleep 6; $k delete $(one api) --grace-period=0 --force >/dev/null 2>&1) & shoot kill-api 20; wait; settle
echo "2. new version of the API rolled out"; (sleep 4; $k rollout restart deploy/api >/dev/null; $k rollout status deploy/api --timeout=120s >/dev/null) & shoot update-api 35; wait; settle
echo "3. new version of the edge rolled out"; (sleep 4; $k rollout restart deploy/edge >/dev/null; $k rollout status deploy/edge --timeout=120s >/dev/null) & shoot update-edge 35; wait; settle
echo "4. one edge copy killed without warning"; (sleep 6; $k delete $(one edge) --grace-period=0 --force >/dev/null 2>&1) & shoot kill-edge 20; wait; settle
echo "5. a broken release (it never becomes ready)"; (sleep 3; $k set env deploy/api BOARDS=/data/nowhere/boards.bin >/dev/null) & shoot bad-release 25; wait; $k get pods -l app=api --no-headers | awk '{print "   "$2,$3}'; $k rollout undo deploy/api >/dev/null; settle; echo "   after undo: $($k get pods -l app=api --no-headers | awk '{printf $2" "$3"; "}')"
echo "6. database killed"; (sleep 4; $k delete pod db-0 --grace-period=0 --force >/dev/null 2>&1) & shoot kill-db 15; wait; $k wait --for=condition=Ready pod/db-0 --timeout=90s >/dev/null; sleep 5
W="{\"trip\":\"1\",\"stop\":\"100\",\"told\":$(( $(date +%s)+1800 )),\"push\":\"https://web.push.apple.com/x\"}"
$k exec gun -- node -e "fetch('http://edge:8080/v1/calgary/watches/11111111-1111-4111-8111-111111111111',{method:'PUT',body:process.argv[1]}).then(r=>console.log('   save a warning after recovery:',r.status))" "$W"
echo "7. collector killed"; $k delete $(one collector) --now >/dev/null; shoot kill-collector 10; $k rollout status deploy/collector --timeout=90s >/dev/null
echo "restarts: $($k get pods --no-headers | awk '{printf $1"="$4" "}')"
$k delete pod gun --now >/dev/null
