#!/bin/bash
# The whole proof on one computer, from nothing: tests, two pretend servers, phones, bad signal, top speed, then breaking things.
# Takes about 25 minutes. Needs Docker, Node 24 and Chromium for Playwright; the iPhone part needs a Mac.   Results go to DATA/proof-run.
set -uo pipefail; cd "$(dirname "$0")/.."; export DATA=${DATA:-$HOME/Developer/willimakeit-data}; R=$DATA/proof-run; mkdir -p "$R"; BAD=0
part(){ local n=$1 f=$2 want=$3; shift 3; printf '%s  %-44s' "$(date +%H:%M)" "$n"; if "$@" > "$R/$f" 2>&1 && ! grep -qE "$want" "$R/$f"; then echo ok; else echo "PROBLEM: see $R/$f"; BAD=1; fi; }
wait_ready(){ for _ in $(seq 180); do curl -skf https://localhost:8443/v1/calgary/groups/7 >/dev/null && scripts/lab.sh who | grep -q 'spare_ready 1' && return 0; sleep 1; done; return 1; }
iphone(){ local o=$DATA/out/iphone; mkdir -p "$o"; swiftc -O tests/iphone/main.swift -o "$o/iphone" 2>/dev/null || return 1; for s in "390 844 light" "320 568 dark" "430 932 light"; do set -- $s; mkdir -p "$o/$1"; cp tests/iphone/steps.js "$o/$1/"; echo "== $s"; "$o/iphone" https://localhost:8443/ "$o/$1" "$1" "$2" "$3" || return 1; done; }
part "all tests" 1-tests.txt "a line no test prints" scripts/check.sh
scripts/lab.sh down >/dev/null 2>&1; part "two servers, a watcher and a CDN start" 2-start.txt "a line no test prints" scripts/lab.sh up
part "both databases and answers ready" 3-ready.txt "a line no test prints" wait_ready
[ "$(uname)" = Darwin ] && part "the page in iPhone's engine, 3 sizes" 4-iphone.txt "FAILED|too wide [1-9]|buttons [1-9]|texts [1-9]" iphone
part "good, busy, weak and no signal" 5-signal.txt "Error|ERRORS" node load/phones.mjs "$R"
part "slow phone" 6-slowphone.txt "Error" node load/slowphone.mjs
part "2,000 to 60,000 answers a second" 7-speed.txt '"broken":[1-9]|"[45][0-9][0-9]":' load/speed.sh
part "ten things broken under load" 8-broken.txt "missing from the database at the end: [1-9]|all: [0-9]* answers, [1-9]" load/lab.sh
echo; tail -20 "$R/8-broken.txt"; [ $BAD = 0 ] && echo "Everything held." || { echo "Something didn't hold."; exit 1; }
