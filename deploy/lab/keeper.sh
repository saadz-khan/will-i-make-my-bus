#!/bin/bash
# Runs PostgreSQL on one machine and does what the referee says: be in charge, or copy the machine that is.
set -u; export PGPASSWORD=$POSTGRES_PASSWORD PGCONNECT_TIMEOUT=2
say(){ echo "{\"keeper\":\"$ME\",\"event\":\"$*\"}"; }
leader(){ wget -qO- -T 2 "http://$REFEREE/leader" 2>/dev/null; }
until L=$(leader) && [ -n "$L" ]; do sleep 1; done
stop(){ kill -INT "$PG" 2>/dev/null; wait "$PG" 2>/dev/null; }
trap 'stop; exit 0' TERM INT
COMMON=(-c "listen_addresses=*" -c wal_level=replica -c hot_standby=on -c wal_keep_size=256MB -c wal_sender_timeout=5s -c wal_receiver_timeout=5s -c wal_receiver_status_interval=1s -c shared_buffers=128MB -c max_connections=60)
copy(){ # start again from the machine in charge: small database, so a fresh copy is simpler and safer than repairing
  say "copying from $1"; rm -rf "${PGDATA:?}"/*
  until pg_basebackup -h "$1" -U postgres -D "$PGDATA" -R -X stream -c fast -d "host=$1 user=postgres application_name=spare" 2>/tmp/copy; do
    L2=$(leader); [ -n "$L2" ] && [ "$L2" != "$1" ] && return 1; rm -rf "${PGDATA:?}"/*; sleep 2; done
  chmod 700 "$PGDATA"; sed -i '/synchronous_standby_names/d' "$PGDATA/postgresql.auto.conf"; }
while true; do
  if [ "$L" = "$ME" ]; then
    if [ -f "$PGDATA/PG_VERSION" ]; then rm -f "$PGDATA/standby.signal"; else NEW=1; fi
    docker-entrypoint.sh postgres "${COMMON[@]}" & PG=$!; ROLE=leader
    if [ "${NEW:-}" ]; then NEW=; until pg_isready -q -h 127.0.0.1 -U postgres; do sleep 0.5; done; grep -q '^host replication all all' "$PGDATA/pg_hba.conf" || echo 'host replication all all scram-sha-256' >> "$PGDATA/pg_hba.conf"; pg_ctl reload -s; fi
  else
    copy "$L" || { L=$(leader); continue; }
    postgres "${COMMON[@]}" & PG=$!; ROLE=spare
  fi
  say "running as $ROLE"
  while kill -0 "$PG" 2>/dev/null; do
    sleep 1; N=$(leader); [ -z "$N" ] && continue # no word from the referee: change nothing
    if [ "$N" = "$ME" ] && [ $ROLE = spare ]; then pg_ctl promote -s && ROLE=leader && say "took over"; fi
    if [ "$N" != "$ME" ] && [ $ROLE = leader ]; then say "no longer in charge"; kill -QUIT "$PG"; break; fi
  done
  wait "$PG" 2>/dev/null; sleep 1; N=$(leader); L=${N:-$L}
done
