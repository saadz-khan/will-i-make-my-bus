#!/bin/bash
# usage: run.sh '{"name":..,"host":..}'
docker run --rm --network wimi --cpus 6 -v $(cd "$(dirname "$0")/.." && pwd):/app:ro -v ${DATA:-$HOME/Developer/willimakeit-data}:/data:ro node:24-alpine node /app/load/gun.mjs "$1"
