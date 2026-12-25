#!/bin/bash
# The whole system on a throwaway Kubernetes cluster on this Mac.   usage: k8s.sh up | scaling | down
set -euo pipefail
cd "$(dirname "$0")/.."; D=${DATA:-$HOME/Developer/willimakeit-data}; export KUBECONFIG=$D/tools/kubeconfig # never your own ~/.kube/config
KIND=$(command -v kind || echo "$D/tools/kind"); NODE=kindest/node:v1.36.4@sha256:099e049362a1526b2db71494e1947aae99bd16290d7c895f2b7ea312e3cbfaed
case "${1:-}" in
down) "$KIND" delete cluster --name wimi ;;
up)
  "$KIND" get clusters 2>/dev/null | grep -qx wimi || "$KIND" create cluster --name wimi --config deploy/k8s/kind.yaml --image $NODE
  for t in node python edge; do docker build -q -f deploy/Dockerfile --target $t -t willimakeit-$t:dev . >/dev/null; done
  docker tag postgres:17-alpine postgres:17-alpine # must be here already
  for i in willimakeit-node:dev willimakeit-python:dev willimakeit-edge:dev postgres:17-alpine; do docker save --platform linux/$(docker version -f '{{.Server.Arch}}') $i | docker exec -i wimi-control-plane ctr -n k8s.io images import - >/dev/null; done
  kubectl create namespace willimakeit --dry-run=client -o yaml | kubectl apply -f - >/dev/null
  if ! kubectl -n willimakeit get secret willimakeit >/dev/null 2>&1; then # made here, never written to a file
    PW=$(openssl rand -hex 16); kubectl -n willimakeit create secret generic willimakeit --from-literal=DB_PASSWORD=$PW --from-literal=DATABASE_URL=postgres://postgres:$PW@db/wimi >/dev/null
  fi
  kubectl apply -k deploy/k8s
  kubectl -n willimakeit rollout status statefulset/db deployment/collector deployment/api deployment/warnings deployment/edge --timeout=300s ;;
scaling) # gives the autoscaler its numbers. The key is made here and lives only in the cluster
  T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 30 -subj /CN=scaler.willimakeit.svc -addext subjectAltName=DNS:scaler.willimakeit.svc -keyout "$T/tls.key" -out "$T/tls.crt" 2>/dev/null
  kubectl -n willimakeit create secret tls scaler-tls --cert="$T/tls.crt" --key="$T/tls.key" --dry-run=client -o yaml | kubectl apply -f - >/dev/null
  sed "s/caBundle: CA/caBundle: $(base64 < "$T/tls.crt" | tr -d '\n')/" deploy/k8s/scaling/scaler.yaml | kubectl apply -f -
  kubectl -n willimakeit rollout restart deploy/scaler >/dev/null; kubectl -n willimakeit rollout status deploy/scaler --timeout=120s
  for a in metrics external.metrics; do kubectl wait --for=condition=Available apiservice/v1beta1.$a.k8s.io --timeout=60s; done ;;
*) echo "usage: k8s.sh up | scaling | down"; exit 1 ;;
esac
