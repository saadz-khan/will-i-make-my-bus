#!/bin/bash
# Records the city's live feed on a GitHub machine and saves it to this repo's "bus-recordings" release.   usage: record.sh HH:MM (Calgary time to stop)
# MINUTES=3 record.sh x   records 3 minutes, to try it.
set -euo pipefail; cd "$(dirname "$0")/.."; export TZ=Etc/GMT+6 # Calgary, all year
LAST=2027-01-29; R=bus-recordings; O=$PWD/recording; mkdir -p "$O"
if [ -n "${MINUTES:-}" ]; then END=$(( $(date +%s) + MINUTES * 60 )); else
  [[ $(date +%F) > $LAST ]] && { echo "The test is over. Nothing to record."; exit 0; }
  END=$(date -d "$(date +%F) $1" +%s); fi
[ "$(date +%s)" -lt $((END - 30)) ] || { echo "Started after $1: nothing left to record in this part."; exit 0; }
BAD=0; docker run --rm --init --user "$(id -u)" -v "$PWD/ingest:/app:ro" -v "$O:/out" -e PYTHONDONTWRITEBYTECODE=1 python:3.11-slim python /app/record.py --out /out --until "$END" || BAD=$?
gh release view $R >/dev/null 2>&1 || gh release create $R --prerelease --title "Recorded bus data" --notes "What Calgary's live bus feed said, about every 30 seconds, for checking the promise in this repo. How it is used: docs/weekday-test.md. Times are UTC-6. Contains information licensed under the Open Government Licence - City of Calgary."
for d in "$O"/20*/; do [ -d "$d" ] || continue
  D=$(basename "$d"); gunzip "$d"/*.gz; F=$D-from-$(ls "$d" | sed -n 's/^tu_\([0-9]*\).*/\1/p' | sort -n | head -1 | xargs -I{} date -d @{} +%H%M).tar.xz
  tar -C "$O" -cf - "$D" | xz -T0 -6 > "$O/$F"; gh release upload $R "$O/$F" --clobber; echo "saved $F, $(du -h "$O/$F" | cut -f1), $(ls "$d" | grep -c ^tu_) trip files" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"; done
if [ -s "$O/timetable.zip" ]; then S=$(sha256sum "$O/timetable.zip" | cut -d' ' -f1) # the printed timetable only when it changed
  gh release view $R --json assets --jq '.assets[].digest' | grep -q "$S" || { mv "$O/timetable.zip" "$O/timetable-from-$(date +%F).zip"; gh release upload $R "$O"/timetable-from-*.zip --clobber; }; fi
exit $BAD
