#!/bin/sh
# Replays recorded days forwards and compares the promise with simple habits.   usage: judge.sh OUT_FOLDER [only after this unix time] DAY...
set -e; cd "$(dirname "$0")/.."; D=${DATA:-$HOME/Developer/willimakeit-data}; OUT=$1; AFTER=$2; shift 2; mkdir -p "$D/$OUT"; rm -rf "$D/$OUT/days"
docker run --rm --network none --user "$(id -u)" -v "$PWD:/app:ro" -v "$D:/data" -e PYTHONDONTWRITEBYTECODE=1 python:3.11-slim python /app/model/learn.py --gtfs /data/live-gtfs/calgary.zip --out "/data/$OUT" --samples "/data/$OUT/samples.json" --views $(for d in "$@"; do echo "/data/history/$d"; done) > "$D/$OUT/curves.txt"
node model/compare.ts "$D/$OUT/samples.json" "$AFTER"
