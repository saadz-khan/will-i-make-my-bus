#!/bin/bash
# Everything CI runs, and nothing CI doesn't. Needs Docker and Node 24 or later. Takes about a minute.
set -euo pipefail
cd "$(dirname "$0")/.."
step(){ printf '\n== %s\n' "$1"; }
step "types";            npx tsc -p .
step "colours";          node scripts/contrast.mjs | grep -v '^ok' || true; node scripts/contrast.mjs >/dev/null
step "page";             npm run -s build
step "phone sums, alerts"; node --test tests/plan.test.ts tests/ops.test.ts
step "collector, learning"; docker run --rm --network none -e PYTHONDONTWRITEBYTECODE=1 -v "$PWD:/app:ro" python:3.11-slim sh -c 'cd /app && python -W ignore tests/test_ingest.py && python -W ignore tests/test_learn.py'
step "warnings, with a real database"
docker rm -f wimi-check-db >/dev/null 2>&1 || true; trap 'docker rm -f wimi-check-db >/dev/null 2>&1 || true' EXIT
docker run -d --name wimi-check-db -p 127.0.0.1::5432 -e POSTGRES_PASSWORD=local postgres:17-alpine >/dev/null
for _ in $(seq 40); do docker exec wimi-check-db pg_isready -q -U postgres -h 127.0.0.1 && break; sleep 0.5; done
DATABASE_URL="postgres://postgres:local@$(docker port wimi-check-db 5432/tcp | head -1)/postgres" node --test tests/system.test.ts
step "a rider's phone";  npm run -s e2e
step "alerts, with Prometheus's own tool"
docker run --rm --network none --entrypoint promtool -v "$PWD/deploy/monitoring:/m:ro" prom/prometheus:v3.17.0 check config /m/prometheus.yml
docker run --rm --network none --entrypoint promtool -v "$PWD/deploy/monitoring:/m:ro" prom/prometheus:v3.17.0 test rules /m/alerts_test.yml
step "container files";  docker compose config -q
printf '\nAll checks passed.\n'
