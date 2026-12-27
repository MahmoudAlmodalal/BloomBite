#!/usr/bin/env bash
# Dedicated, disposable catalog and registration preview.
set -euo pipefail
cd "$(dirname "$0")/.."
export LOCAL_DB_PASS=$(openssl rand -hex 32)
export LOCAL_DJANGO_KEY=$(openssl rand -hex 48)
stack=(docker compose --env-file /dev/null -p bloombite-local -f deploy/local.yaml)
case ${1:-start} in
  stop) "${stack[@]}" down; exit ;;
  start|build) ;;
  *) echo "Usage: $0 [start|build|stop]" >&2; exit 2 ;;
esac
if [[ -n $("${stack[@]}" ps -aq) ]]; then
  echo "Local containers exist. Use stop to discard their disposable data before restarting." >&2
  exit 1
fi
for role in api web; do
  if [[ ${1:-start} == build ]] || ! docker image inspect "bb-$role:local" >/dev/null 2>&1; then
    args=()
    if [[ -n ${BUILD_CA:-} ]]; then args+=(--secret "id=build_ca,src=$BUILD_CA"); fi
    docker build "${args[@]}" -f "deploy/$role.Dockerfile" -t "bb-$role:local" .
  fi
done
"${stack[@]}" up --wait --wait-timeout 300 -d
echo 'Local test data only. Web http://127.0.0.1:3100  Mail http://127.0.0.1:8125'
