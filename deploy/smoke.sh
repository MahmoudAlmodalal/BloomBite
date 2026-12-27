#!/usr/bin/env bash
# Exercise final images without publishing ports or contacting any provider.
set -euo pipefail
api_image=${1:?API image}
web_image=${2:?web image}
id=bb-smoke-$(openssl rand -hex 6)
cleanup() {
  docker rm -f "$id-web" "$id-api" "$id-db" >/dev/null 2>&1 || true
  docker network rm "$id" >/dev/null 2>&1 || true
}
docker network create --internal "$id" >/dev/null
trap cleanup EXIT
export POSTGRES_PASSWORD=$(openssl rand -hex 32)
export DJANGO_SECRET_KEY=$(openssl rand -hex 48)
docker run -d --network "$id" --name "$id-db" -e POSTGRES_PASSWORD postgres:16 >/dev/null
for attempt in {1..40}; do
  if docker exec "$id-db" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
args=(--network "$id" --read-only --tmpfs /tmp --cap-drop ALL
  -e POSTGRES_PASSWORD -e DJANGO_SECRET_KEY -e POSTGRES_HOST="$id-db"
  -e POSTGRES_DB=postgres -e POSTGRES_USER=postgres
  -e DJANGO_ENV=staging -e DJANGO_TRUST_PROXY_HTTPS=true
  -e DJANGO_ALLOWED_HOSTS=api.example.test -e WEB_ORIGINS=https://web.example.test
  -e CATALOG_MEDIA_ORIGIN=https://media.example.test -e DELIVERY_ACCESS_FILE=/tmp/points.json)
docker run --rm "${args[@]}" "$api_image" python manage.py migrate --noinput --verbosity=0
docker run -d --name "$id-api" "${args[@]}" "$api_image" >/dev/null
docker exec "$id-api" python -c 'from pathlib import Path; Path("/tmp/points.json").write_text("""[["31.5","34.5"]]""")'
for attempt in {1..25}; do
  if docker exec "$id-api" python probe.py 2>/dev/null; then break; fi
  sleep 1
done
docker exec "$id-api" python probe.py
for job in deliver_challenges deliver_notifications expire_orders; do
  docker exec "$id-api" python manage.py "$job"
done
docker run -d --network "$id" --name "$id-web" -e BB_SUPPORT_EMAIL=help@example.test "$web_image" >/dev/null
for attempt in {1..30}; do
  if docker exec "$id-web" node -e 'fetch("http://127.0.0.1:3000/favicon.ico").then(r=>process.exit(r.ok?0:1))' 2>/dev/null; then
    echo "API, workers and web ready on an isolated network"
    exit 0
  fi
  sleep 1
done
exit 1
