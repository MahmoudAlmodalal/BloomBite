# Marketplace monitoring (#172)

Run one `python manage.py monitor_marketplace` job per API host every minute
under its service account. Use the same database, release and environment as
the API. Keep staging receivers, files and credentials separate from production.
Set these environment variables through the deployment's configuration store.

| Setting | Value |
| --- | --- |
| `BB_MONITOR_ORIGIN` | HTTPS Django origin. The probe reads `/health/ready`. |
| `BB_MONITOR_RECEIVER` | Dedicated HTTPS endpoint for this environment and host. Treat the URL as a secret. No redirects or URL user information. |
| `BB_CHECKOUT_TELEMETRY` | Same absolute path in API and monitor. Pre-create a mode 0600 empty file on a local POSIX filesystem in a private directory outside web roots and backups. |

HTTP is accepted only on literal loopback addresses for local drills. Both
network calls have three-second timeouts. The job writes one JSON snapshot to
stdout and POSTs it to the receiver, including when healthy. A non-2xx or
unreachable receiver fails the command. Monitor job failures and two missing
consecutive snapshots independently of the receiver. Never infer recovery
from a missing report.

The receiver should deduplicate by host and alert name in `active`. Resolve
only when a later snapshot includes a healthy measurement of that same
signal. A missing metric means unknown. If the database is down, readiness
fails and the command omits queue metrics. The receiver should preserve
existing incidents until measurements resume. Route and verify notifications
with the designated on-call team before opening any traffic.

## Response guide

These are initial rehearsal thresholds. Confirm owners and limits for each
release in the approval register.

| Signal and trigger | Owner | Contain, reconcile and recover |
| --- | --- | --- |
| `readiness` probe failure or unreadable queues | Platform | Pause intake, check API and database dependencies. Restore connectivity and inspect outstanding orders before resuming. |
| `checkout_latency` p95 at least 2,000 ms over five minutes | API | Inspect saturation, worker availability and database latency. Reduce intake until the window recovers. |
| `checkout_failures` any checkout HTTP 5xx in five minutes | Orders | Correlate request IDs, read persisted orders and payment state before retry. Reuse the original submission key. |
| `payment_review` any order with an event requiring review | Finance | Pause new affected payments, compare provider and ledger outcomes and use the reconciliation console. Never charge again to test recovery. |
| `kitchen_overdue` awaiting acceptance past its deadline | Restaurant operations | Contact the kitchen, check expiry processing and confirm the final state with support. |
| `unassigned_deliveries` unassigned trip at least five minutes old | Dispatch | Check fleet availability, inspect outstanding offers and confirm assignment or resolution. |
| `failed_jobs` terminal inbox or push failure | Messaging | Inspect delivery outcomes, permissions and provider status. Reconcile deliveries before any approved retry. Never erase failed records to clear an alert. |
| `stalled_jobs` pending inbox, push or email work at least five minutes past due | Messaging | Restore workers and verify backlog drain and one outcome per event. |
| `telemetry_unavailable` absent or unreadable checkout log | Platform | Check environment, file ownership, disk capacity and API write warnings. Verify a synthetic checkout before accepting metrics again. |

## Privacy and drill evidence

* Telemetry records the timestamp, elapsed milliseconds, status and generated
  request ID for quote, quote review and order submission POSTs. A successful
  order also records its validated public reference. Match `X-Request-ID` to
  the protected local file, then look up the reference in the authorized
  console. Do not copy raw requests, payment data or customer details to alerts.
* The monitor forwards counts and at most five references per affected order
  queue and five failed request IDs. Protect these identifiers and apply the
  approved retention policy to the local file, scheduler output and receiver.
  The local log compacts at 4 MiB, keeping the newest half. During heavy traffic
  this can shorten the observed five-minute window. With no requests the p95
  is null. Check local file writes and volume independently.
* Run `python -m pytest -q apps/alerts/tests/test_marketplace_monitor.py` from
  `backend/` against disposable PostgreSQL. The tests use an ephemeral loopback
  HTTP server, simulate failures and verify healthy snapshots and redaction.
* Repeat in isolated staging with the designated receiver. Record revision,
  environment, on-call contact, fault time, receipt and recovery times and
  sanitized samples for every signal. Confirm routing and missing heartbeat
  behavior. The loopback drill alone leaves the staging requirement open.
