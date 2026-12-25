#!/bin/bash
# How much traffic can the pretend hosting take?   Needs scripts/lab.sh up. Takes about 2 minutes.   usage: speed.sh [rates...]
cd "$(dirname "$0")/.."; D=${DATA:-$HOME/Developer/willimakeit-data}; [ $# -gt 0 ] || set -- 2000 10000 20000 40000 60000; DAY=$(( ($(TZ=Etc/GMT+6 date +%u) + 6) % 7 ))
gun(){ docker run --rm --network wimilab_lab --ip 10.77.0.31 -v "$PWD/load:/l:ro" -v "$D:/data:ro" node:24-alpine node /l/gun.mjs "{\"name\":\"$1\",\"host\":\"cdn\",\"port\":8080,\"rate\":$2,\"seconds\":20,\"conns\":512,\"workers\":4,\"mode\":\"page\",\"day\":$DAY}" | cut -c1-500; }
for r in "$@"; do gun "$r a second" $r & sleep 12; docker stats --no-stream --format '{{.Name}} {{.CPUPerc}}' | grep -E 'wimilab-(a|b)-(api|front)|cdn' | tr '\n' ' '; echo; wait; done
echo "the CDN loses everything half way:"; gun "20000 a second" 20000 & sleep 10; docker exec wimilab-cdn-1 sh -c 'rm -rf /tmp/c/*'; wait
