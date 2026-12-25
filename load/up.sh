#!/bin/bash
# Starts a private copy of the whole system on its own Docker network. No ports are opened on this Mac.
set -e
cd "$(dirname "$0")/.."; D=${DATA:-$HOME/Developer/willimakeit-data}; mkdir -p $D/snap
docker network inspect wimi >/dev/null 2>&1 || docker network create wimi >/dev/null
docker run -d --rm --name wimi-db --network wimi --cpus 2 -m 1g -e POSTGRES_PASSWORD=local -e POSTGRES_DB=wimi -v $PWD/notifier/migrations:/docker-entrypoint-initdb.d:ro postgres:17-alpine >/dev/null
for i in 1 2; do docker run -d --rm --name wimi-api$i --network wimi --network-alias api$i --cpus 1 -m 256m -v $PWD:/app:ro -v $D:/data:ro -e DATABASE_URL=postgres://postgres:local@wimi-db/wimi -e PUSH_HOSTS=push -e PUSH_INSECURE=1 node:24-alpine node /app/api/server.ts >/dev/null; done
docker run -d --rm --name wimi-ingest --network none --cpus 1 -v $PWD/ingest:/app:ro -v $D:/data python:3.11-slim python /app/run.py --gtfs /data/gtfs/calgary-2026-12-01.zip --out /data/snap --replay /data/replay --speed 1 --loop >/dev/null
sleep 2
docker run -d --rm --name wimi-edge --network wimi --network-alias edge --cpus 2 -v $PWD/web/dist:/web:ro -v $PWD/deploy/edge.conf:/etc/nginx/nginx.conf:ro -v $PWD/deploy/compose/upstream.conf:/etc/nginx/upstream.conf:ro nginx:1.30.6 >/dev/null
