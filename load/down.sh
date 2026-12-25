#!/bin/bash
docker rm -f wimi-db wimi-api1 wimi-api2 wimi-ingest wimi-edge wimi-push wimi-w1 wimi-w2 wimi-w3 >/dev/null 2>&1; docker network rm wimi >/dev/null 2>&1; true
