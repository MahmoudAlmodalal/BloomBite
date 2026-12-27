# Isolated deployment prerequisites (#165)

Use independent deployment projects for development, staging and production. Run Django, scheduled commands and the worker processes from the same locked backend build and environment in each project. Provision separate PostgreSQL 16 databases and roles, media origins and buckets, secrets, mail and notification destinations and backups. Deny network access between projects. Neither a client setting nor a database name alone proves isolation.

| Setting | Development and test | Staging and production |
| --- | --- | --- |
| DJANGO_ENV | development or test on loopback only | staging or production |
| DJANGO_ALLOWED_HOSTS | localhost and 127.0.0.1 | exact service hosts |
| WEB_ORIGINS, CATALOG_CORS_ALLOWED_ORIGINS | isolated browser origins | HTTPS origins in this project only |
| CATALOG_MEDIA_ORIGIN | local fixtures | separate HTTPS media origin |
| DJANGO_SECRET_KEY, POSTGRES_* | disposable values | unique values from the environment's secret manager |
| IDENTITY_API_BASE_URL, CATALOG_API_BASE_URL | local service | matching Django origin for the Next server |
| Flutter ACCOUNT_API_BASE_URL and catalog origin | emulator or local service | build separately for each environment with matching HTTPS origins |

Keep development .env files out of deployed images. Require HTTPS at ingress. Do not package the browser fixture server, local data or seed jobs into a deployment command. Leave payment sandbox approval, QA preview flags, provider credentials and pilot approval unset. Use DJANGO_ENV=test with an entirely disposable database for simulated payments. Align DASHBOARD_ROLLOUT_GROUPS on both servers. Start with every migration group off. Rehearse and verify each group including the legacy fallback before switching it on.

## Candidate verification

1. Apply compatible migrations to the isolated database and deploy the API and workers first. GET /health/ready checks the database and deployment settings without returning their contents. Verify a bad trusted origin and a disconnected database both produce 503.
2. Trace a test order and its notification delivery through the staging worker and designated test mailbox. Check deployment identifiers for DB, media, API, client and worker and record evidence of isolation. Never copy real records into a test environment.
3. Verify API compatibility with older clients. Deploy the matching Next build and signed mobile clients last. Confirm redirected GET links, denied writes, downloads and direct mobile API access. Pause intake before rollback. Roll back clients before the API and retain compatible database columns.
4. Record a recovery owner and an isolated restore rehearsal before enabling the pilot. Check monitoring, reconcile work and obtain explicit release owner authorization separately. Local results do not approve staging or production.
