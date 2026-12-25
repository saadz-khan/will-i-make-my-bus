#!/bin/sh
# Nightly: learn from the recorded days, then check the promise on a day the model never saw.
# A failed run leaves yesterday's model in place.
set -e
cd "$(dirname "$0")/.."; D=${DATA:-$HOME/Developer/willimakeit-data}; FROM=${1:-history/20*}
docker run --rm --network none --user "$(id -u)" -v "$PWD:/app:ro" -v "$D:/data" -e PYTHONDONTWRITEBYTECODE=1 python:3.11-slim sh -c "python /app/model/learn.py ${FINISHED:---finished-only} --gtfs /data/live-gtfs/calgary.zip --out /data/model --samples /data/model/samples.json /data/$FROM"
docker run --rm --network none --user "$(id -u)" -v "$PWD:/app:ro" -v "$D:/data" node:24-alpine node /app/model/check.ts /data/model/samples.json /data/model
