# BloomBite deployment

Use this stack for a single Linux host per environment with Docker Compose 2.30+, host Caddy and an independent, managed PostgreSQL 16 service. It runs Next.js, Django on Gunicorn, expiry, inbox, email and monitoring workers. Each project binds HTTP to loopback only. Configure ingress filtering before starting Caddy. Restrict staging and pilot access to approved networks and devices, including the API hostname. The app host needs HTTPS access to that hostname. No provider accounts, firewall, DNS records, uploads or payment transfers are created by these commands.

## Prepare each environment

1. Give staging and production different hosts, service credentials, databases, media, monitoring receivers, SMTP destinations, backups and network boundaries. Enable point-in-time recovery. Provision a dedicated PostgreSQL role and database with schema permissions for the migrations. Allow connections only from that environment. Use the issuer certificate for the managed database and its exact TLS hostname.
2. Copy `stack.example` to a private `stack.env` and `backend.example` to `backend.env` in the absolute CONFIG_DIR, outside the checkout. Use a secret manager and restrict these files to the deploy operator. Backend values use raw Compose env-file format, so omit shell quotes. Generate a unique Django secret of at least 50 random characters. The public support address is displayed to users. Route staging mail to a test inbox. Follow [monitoring](../docs/backend/Monitoring.md) for the receiver and on-call drill.
3. Put `postgres-ca.pem`, `access.json` and `places.json` in CONFIG_DIR/data. Grant read access to container UID 10001. Use operator-approved [delivery data](../docs/backend/Delivery.md) with public place names. Never ship the sample access index. Provision a private CONFIG_DIR/telemetry directory and a regular file named `checkout` owned by container UID 10001 with mode 0600. Account for host UID mapping with rootless Docker. Keep it out of backups.
4. Set STAGE to staging or production. Set REVISION to a clean commit SHA. Keep the default pilot, delivery, promotion and payment switches off. Leave public approval unset. Supply only WEB_HOST, API_HOST, WEB_PORT and API_PORT from the stack file to the Caddy service. Validate the supplied Caddyfile with `caddy validate --config deploy/Caddyfile --adapter caddyfile`. Check certificate issuance, renewal and redirect behavior. Caddy overwrites the forwarded scheme. Never expose the backend port directly.
5. Build on a clean runner with network access to the pinned dependencies and Google Fonts. For a private build proxy, pass its CA bundle to Docker BuildKit via `--secret id=build_ca,src=/path/to/bundle.pem`. Do not copy it to the runtime image.

## Rehearse an isolated candidate

Run from the repository root on the matching host in a clean shell without overrides. Review [the release checklist](../docs/Release.md). These commands use staging. For a separately approved production candidate use a different host, path and project name.

```bash
set -euo pipefail
file=/etc/bloombite/staging/stack.env
python3 deploy/validate.py staging "$file"
stack=(docker compose --env-file "$file" --project-name bloombite-staging -f deploy/compose.yaml)
revision=$(git rev-parse HEAD)
test -z "$(git status --porcelain)"
grep -Fxq "REVISION=$revision" "$file"
"${stack[@]}" build api web
bash deploy/smoke.sh "bloombite-api:$revision" "bloombite-web:$revision"
"${stack[@]}" run --rm --no-deps api python preflight.py
"${stack[@]}" run --rm --no-deps api python manage.py migrate --plan
```

The smoke test creates an internal Docker network and disposable PostgreSQL. It uses synthetic points and no external providers. The separate preflight checks the actual API configuration, telemetry file and verified database connection. Run `validate.py staging "$file" --compare /secure/production/stack.env` only on a configuration host already authorized for both deployments. Its comparison catches reused values. Confirm actual database, mailbox, media and worker isolation with tracing on the respective hosts.

After a reviewed [backup and restore](backup/README.md), verify additive migrations are compatible with the previous API. Store the tested images by immutable digest and promote those exact images. On a new host, load and tag the approved images before using the commands below.

```bash
"${stack[@]}" run --rm --no-deps api python manage.py migrate --noinput
"${stack[@]}" run --rm --no-deps api python manage.py migrate --check
"${stack[@]}" up -d --no-build --wait api
"${stack[@]}" up -d --no-build --wait mail inbox expiry monitor web
"${stack[@]}" ps
```

Check HTTPS readiness and the bilingual sign-in pages through ingress. Confirm the support address is visible. Perform a controlled registration and recovery. Verify received mail, inbox events and actual monitoring notifications, including missing heartbeat detection outside the stack. Investigate unhealthy services before admitting any customers. Docker marks failed jobs unhealthy and does not restart a process solely because of health status.

Follow [pilot controls](../docs/backend/PilotControls.md) for the separate activation decision. Enable only approved delivery modes and cash after sign-off. Test [one continuous order and settlement](../docs/backend/MarketplaceRehearsal.md), two devices, lost responses and operator pause/resume. Keep electronic payments and external push disabled. For a rollback, pause intake first, preserve in-flight data and follow [the recovery sequence](../docs/backend/Recovery.md). Restore the previous image tags and compatible configuration for web and workers before the API. Do not reverse schema migrations blindly.
