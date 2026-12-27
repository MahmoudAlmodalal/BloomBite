# Recovery rehearsal

## Disposable local PostgreSQL

Run from `backend/` with the locked development dependencies, Docker and no production credentials. Use a fresh PostgreSQL 16 container bound only to loopback. The example generates a temporary password and removes the container on exit.

```bash
(
  set -eu
  export POSTGRES_PASSWORD="$(.venv/bin/python -c 'import secrets; print(secrets.token_urlsafe())')"
  container=$(docker run --rm -d -e POSTGRES_PASSWORD -p 127.0.0.1::5432 postgres:16)
  trap 'docker stop "$container" >/dev/null' EXIT
  for attempt in {1..30}; do
    if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres; then break; fi
    sleep 1
  done
  docker exec "$container" pg_isready -h 127.0.0.1 -U postgres
  .venv/bin/python -m scripts.rehearse_restore --container "$container"
)
```

The runner discovers the published loopback port and selects test settings with a disposable key and local email. Pytest migrates a randomly named database. Each case makes a PostgreSQL custom-format dump in memory and restores it in one transaction to a new database. It switches the Django connection to the restored copy, compares all order, finance, notification and push model rows, exercises retries, then switches back to the source and drops the copy. The tests use the same application build on both sides. The sandbox simulates provider actions and the payout flow records transfers without moving money.

Expect four passing cases. Each prints the elapsed recovery and retry time in seconds, archive size, table count and populated row counts. Save these results with the source revision, PostgreSQL version, operator and start time in the [release register](../Release.md).

| Fixture | Expected result after recovery |
| --- | --- |
| Cash order waiting for acceptance | Ready service, same receipt, exactly one kitchen order and 107.50 ILS due |
| Pending sandbox payment | Existing session and receipt, one kitchen order after duplicate success callbacks |
| Charge reversed after lost delivery coverage | One return after a repeated callback and no kitchen order |
| Recorded payout awaiting reconciliation | Same statement, one 90.00 ILS payout, a single reconciliation check and zero outstanding |

## Staging release and rollback

The local exercise does not establish staging recovery time or compatibility with previous binaries. Leave #175 pending until the release owner records the following on isolated staging resources.

1. Assign a database recovery operator and an application rollback owner. Record build IDs, migration plan, backup location, recovery targets, worker versions, web version and the previous supported mobile build. Capture references for in-flight orders, payment attempts, reversals, outbox jobs, ledger entries and payouts with amounts grouped by currency.
2. Snapshot staging and its media. Restore into separate resources, prevent outbound provider calls and pause workers until readiness and row reconciliation pass. Record snapshot time, restore start and completion, and the last recovered event. Keep the original database unchanged.
3. Apply compatible additive migrations, deploy the API first, then workers, web and clients. Verify the previous mobile build can read and finish an active order. Exercise both delivery modes and the test-only payment environment.
4. Pause new intake. Roll web and workers back to the previous compatible versions, then the API, preserving the expanded schema. Repeat order submission, callbacks and payout reconciliation with their original identifiers. Compare counts, amounts, statuses and pending work against the captured records. Account for every event after the snapshot before reopening intake.
5. Keep the release blocked for any failed restore, duplicate, missing order or unexplained difference. Preserve sanitized evidence, investigate and rerun the exercise before requesting owner approval.
