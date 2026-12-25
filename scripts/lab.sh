#!/bin/bash
# Pretend hosting on this Mac.   up | down | off a|b (cut the power) | on a|b | cut a|b (unplug its network) | join a|b | city ok|down|slow|cut|frozen | signal good|busy|weak|none | who | ps
set -euo pipefail; cd "$(dirname "$0")/.."; export DATA=${DATA:-$HOME/Developer/willimakeit-data}; export OUT=$DATA/lab
dc(){ docker compose -f deploy/lab/compose.yaml "$@"; }
vm(){ docker run --rm --privileged --cgroupns host -v /sys/fs/cgroup:/cg alpine sh -c "$1"; }
case "${1:-}" in
up) mkdir -p "$OUT/tls"
  [ -f "$OUT/tls/cert.pem" ] || openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 30 -subj /CN=localhost -addext subjectAltName=DNS:localhost,DNS:cdn,IP:127.0.0.1 -keyout "$OUT/tls/key.pem" -out "$OUT/tls/cert.pem" 2>/dev/null; chmod 644 "$OUT/tls/key.pem" # lab only
  for x in "a b" "b a"; do set -- $x; sed "s/OTHER/10.77.0.$([ $2 = a ] && echo 11 || echo 12)/; s/CDN/10.77.0.20/" deploy/lab/upstream.conf > "$OUT/upstream-$1.conf"; done
  vm 'cd /cg; echo "+cpu +memory" > cgroup.subtree_control; for x in a b; do mkdir -p wimi-$x; echo "+cpu +memory" > wimi-$x/cgroup.subtree_control 2>/dev/null; echo "200000 100000" > wimi-$x/cpu.max; echo 4294967296 > wimi-$x/memory.max; done' # each server: 2 processors, 4 GB
  for v in a-data b-data; do docker run --rm -v wimilab_$v:/d alpine sh -c 'mkdir -p /d/live /d/live-gtfs; chown -R 1000 /d'; done
  dc up -d --pull never ;;
down) dc down -v; vm 'rmdir /cg/wimi-a /cg/wimi-b 2>/dev/null; true' ;;
off) docker kill $(docker ps -q --filter label=machine=$2 --filter label=com.docker.compose.project=wimilab) >/dev/null ;;
on) dc start $2 >/dev/null 2>&1; dc up -d --pull never --no-deps $(dc config --services | grep "^$2-") 2>&1 | tail -1 ;;
cut) docker network disconnect wimilab_lab wimilab-$2-1 ;;
join) docker network connect --alias $2 --ip 10.77.0.$([ $2 = a ] && echo 11 || echo 12) wimilab_lab wimilab-$2-1 ;;
city) docker exec wimilab-city-1 wget -qO- http://127.0.0.1/mood/$2; echo ;;
signal) case $2 in good) q="delay 25ms rate 20mbit";; busy) q="delay 150ms 30ms loss 1% rate 1500kbit";; weak) q="delay 400ms 100ms loss 5% rate 200kbit";; none) q="loss 100%";; esac
  docker exec wimilab-cell-1 tc qdisc replace dev eth0 root netem $q ;; # both ways, so a round trip is twice the delay
who) docker exec wimilab-m-1 wget -qO- http://127.0.0.1:7000/metrics ;;
ps) dc ps -a --format '{{.Service}} {{.Status}}' ;;
*) sed -n 2p "$0"; exit 1 ;;
esac
