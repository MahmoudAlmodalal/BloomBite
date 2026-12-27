# Isolated deployment prerequisites (#165)

Use independent deployment projects for development, staging and production. Run Django, scheduled commands and the worker processes from the same locked backend build and environment in each project. Provision separate PostgreSQL 16 databases and roles, media origins and buckets, secrets, mail and notification destinations and backups. Deny network access between projects. Neither a client setting nor a database name alone proves isolation.

| Setting | Development and test | Staging and production |
| --- | --- | --- |
| DJANGO_ENV | development or test on loopback only | staging or production |
| DJANGO_ALLOWED_HOSTS | localhost and 127.0.0.1 | exact service hosts |
| DJANGO_TRUST_PROXY_HTTPS | ignored | false unless behind a trusted TLS terminator |
| DELIVERY_ACCESS_FILE | synthetic fixture | required read-only file of approved drop-off points |
| DELIVERY_PLACES_FILE | optional local places | approved public place index when local search is offered |
| WEB_ORIGINS, CATALOG_CORS_ALLOWED_ORIGINS | isolated browser origins | HTTPS origins in this project only |
| CATALOG_MEDIA_ORIGIN | local fixtures | separate HTTPS media origin |
| DJANGO_SECRET_KEY, POSTGRES_* | disposable values | unique values from the environment's secret manager |
| IDENTITY_API_BASE_URL, CATALOG_API_BASE_URL | local service | matching Django origin for the Next server |
| Flutter ACCOUNT_API_BASE_URL and catalog origin | emulator or local service | build separately for each environment with matching HTTPS origins |

Keep development .env files out of deployed images. Require HTTPS at ingress. Do not package the browser fixture server, local data or seed jobs into a deployment command. Leave payment sandbox approval, QA preview flags, provider credentials and pilot approval unset. Use DJANGO_ENV=test with an entirely disposable database for simulated payments. Align DASHBOARD_ROLLOUT_GROUPS on both servers. Start with every migration group off. Rehearse and verify each group including the legacy fallback before switching it on.

## TLS and reverse proxies

Staging and production redirect HTTP requests to HTTPS and set secure cookies. Probe HTTPS directly. Set `DJANGO_TRUST_PROXY_HTTPS=true` only when network rules restrict the application port to an ingress that removes incoming `X-Forwarded-Proto` values and sets the header from the actual client protocol. The ingress must preserve the approved host. Verify the HTTPS endpoint returns without a redirect loop and HTTP redirects even when the client supplies that header. Check that an API response includes `X-Frame-Options: DENY`.

The initial HSTS policy is host-only for one hour. Run `python manage.py check --deploy` with the deployment environment. Django warns about subdomain coverage (W005) and preload (W021) until explicitly enabled. Review these separately with the domain owner. Set `DJANGO_HSTS_INCLUDE_SUBDOMAINS=true` only once every affected hostname serves HTTPS. Increase `DJANGO_HSTS_SECONDS` after testing certificate renewal and rollback. `DJANGO_HSTS_PRELOAD=true` requires subdomain coverage and at least 31536000 seconds. This flag adds the header directive. Submission to the browser preload list requires a separate decision.

## Delivery data

Mount the [delivery indexes](Delivery.md) at stable paths outside web roots. Replace them atomically. Readiness and order entry reject missing, empty, malformed and sample access indexes. Verify an approved pin, a distant pin and a missing index on staging. Use independently approved data for production. The checks cannot establish geographic accuracy.

Manual address confirmation works without a search provider. If local search is configured, readiness also verifies each place. For a custom `DELIVERY_GEOCODER`, readiness checks that the callable loads. Exercise the provider separately in staging to verify timeout handling and real results.

## Candidate verification

1. Apply compatible migrations to the isolated database and deploy the API and workers first. GET /health/ready checks the database and deployment settings without returning their contents. Verify a bad trusted origin and a disconnected database both produce 503.
2. Trace a test order and its notification delivery through the staging worker and designated test mailbox. Check deployment identifiers for DB, media, API, client and worker and record evidence of isolation. Never copy real records into a test environment.
3. Verify API compatibility with older clients. Deploy the matching Next build and signed mobile clients last. Confirm redirected GET links, denied writes, downloads and direct mobile API access. Pause intake before rollback. Roll back clients before the API and retain compatible database columns.
4. Record a recovery owner and an isolated restore rehearsal before enabling the pilot. Check monitoring, reconcile work and obtain explicit release owner authorization separately. Local results do not approve staging or production.
