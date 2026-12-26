#!/bin/bash
# Downloads recorded days and tests the promise on them, by the rules in docs/weekday-test.md.   usage: weekdays.sh LEARN_DAY... -- TEST_DAY...
# Each test day is judged with what was learned on earlier days only. Needs about 2 GB free while it works, one day at a time.
set -euo pipefail; cd "$(dirname "$0")/.."; D=${DATA:-$HOME/Developer/willimakeit-data}/weekdays; U=https://github.com/saadz-khan/will-i-make-my-bus/releases; mkdir -p "$D/files" "$D/days"
py(){ docker run --rm --network none --user "$(id -u)" -v "$PWD:/app:ro" -v "$D:/data" -e PYTHONDONTWRITEBYTECODE=1 python:3.11-slim python "$@"; }
LIST=$({ curl -sfL "$U/expanded_assets/bus-recordings" | grep -o 'download/bus-recordings/[^"]*' | sed 's/.*\///' || true; ls "$D/files"; } | sort -u); TEST=0; PAST=(); POOL=() # files already here count too
fetch(){ [ -s "$D/files/$1" ] || { curl -sfL -o "$D/files/$1.new" "$U/download/bus-recordings/$1"; mv "$D/files/$1.new" "$D/files/$1"; }; }
for d in "$@"; do
  [ "$d" = -- ] && { TEST=1; continue; }
  P=$(grep "^$d-from-" <<<"$LIST" || true); [ -n "$P" ] || { echo "$d: not recorded"; continue; }
  T=$(grep '^timetable-from-' <<<"$LIST" | awk -v m="timetable-from-$d.zip" '$0 <= m' | tail -1); fetch "$T"
  if [ $TEST = 1 ] || [ ! -s "$D/days/$d.json" ]; then
    rm -rf "${D:?}/now"; mkdir -p "$D/now"; for p in $P; do fetch "$p"; tar -C "$D/now" -xf "$D/files/$p"; done
    LOST=$(py /app/ingest/record.py --check "/data/now/$d"); echo "$d: $LOST of 960 minutes missing between 6 am and 10 pm"
    if [ $TEST = 1 ] && [ "$LOST" -gt "${MAX_LOST:-60}" ]; then echo "$d: left out, more than ${MAX_LOST:-60} minutes missing"; rm -rf "${D:?}/now"; continue; fi
    py /app/model/learn.py --gtfs "/data/files/$T" --out /data --samples "/data/$d.samples.json" --views "${PAST[@]+"${PAST[@]}"}" "/data/now/$d" > "$D/$d.curves.txt"; rm -rf "${D:?}/now"
  fi
  PAST+=("/data/now/$d"); if [ $TEST = 1 ]; then POOL+=("$d=$D/$d.samples.json"); fi
done
[ ${#POOL[@]} -gt 0 ] || { echo "No complete test days yet."; exit 1; }
node --max-old-space-size=8000 model/pool.ts "${POOL[@]}"
