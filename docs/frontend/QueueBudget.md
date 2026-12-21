# Restaurant Queue Pagination & Request Budgets

Platform onboarding queue reads stay bounded as the restaurant dataset grows, coalesce duplicate in-flight reads within one identity shell, cancel superseded searches, and never cache private responses globally or across sessions.

## Server-Side Pagination & Filtering Contract

Reuses `GET /api/v1/staff/restaurants` (`backend/apps/accounts/restaurants_api.py`, documented in `docs/backend/openapi.yaml`):

| Parameter | Default | Bounds | Validation error (`400`) |
| --- | --- | --- | --- |
| `state` | `""` (all) | `""`, `draft`, `submitted`, `returned`, `approved` | `invalid_state` |
| `page` | `1` | `1`..`10000` | `invalid_page` |
| `page_size` | `30` | `1`..`50` | `invalid_page_size` |

- Unknown or repeated query parameters return `400 invalid_query`.
- Every queue and detail response returns `Cache-Control: private, no-store`.
- Submitted applications are ordered before other states with deterministic `updated_at`, `id` tie-breaking.
- Detail reads (`GET /api/v1/staff/restaurants/{restaurant_id}`) reject any query string with `400 invalid_query` and expose only authorized profile fields, setup warnings, and active owner `{id, revision, email}` rows.

## Shell-Scoped In-Flight Coalescing

`src/components/dashboard/reads.ts` provides `createInFlightReadCoordinator()`, instantiated once per `AdminShell` mount (never a module-level singleton):

- **In-flight coalescing only:** Concurrent identical reads sharing the same `scopeKey` (`${userId}:${grantId ?? "none"}`) and canonical `resourceKey` share one upstream `fetch`.
- **No global result caching:** Once an upstream promise settles (resolves or rejects), the entry is removed immediately. Settled private data is never retained in the coordinator.
- **Session & grant isolation:** Different users, different active grants, or separate `AdminShell` instances never share in-flight entries.
- **Superseded cancellation:** Aborting one caller leaves the shared request alive while another subscriber waits; aborting the last subscriber aborts the underlying `AbortController` and skips starting the fetch if cancelled before dispatch.
- **Invalidation after changes:** `reads.clear()` runs on workspace switch, MFA verification transition, sign-out, cross-tab `bloombite-session` storage events, `pagehide`/`pageshow`, manual shell reload, identity scope mismatch, and shell unmount. View retries call `reads.invalidate(scopeKey, prefix)` before refetching. Late resolutions from invalidated requests reject with `AbortError` and never render.

## Numeric Response, Query & Request Budgets

Shared constants live in `src/components/dashboard/reads.ts` (`QUEUE_BUDGETS`) and `backend/apps/accounts/tests/test_queue_budget.py`.

### Server & SQL Budgets (Django HTTP + PostgreSQL)

| Metric | Budget | Enforcement |
| --- | --- | --- |
| Default page size | `30` items | OpenAPI & `restaurants_api.py` |
| Maximum page size | `50` items | Rejects `51+`, `0`, negatives with `400` |
| Default page response bytes (`page_size=30`) | `<= 20,480` B (20 KiB) | `test_queue_budget.py` |
| Maximum page response bytes (`page_size=50`) | `<= 32,768` B (32 KiB) | `test_queue_budget.py` |
| Growth ratio (`N=150` vs `N=50` full page) | `<= 1.15x` | `test_queue_budget.py` |
| Queue SQL queries per request | `<= 4` (constant as N grows) | `CaptureQueriesContext` |
| Detail response bytes | `<= 8,192` B (8 KiB) | `test_queue_budget.py` |
| Detail SQL queries per request | `<= 4` | `CaptureQueriesContext` |

### Seeded Browser Journey Budgets (Playwright)

Journey: sign in & verify MFA -> load `/admin/restaurants` -> filter `state=draft&page_size=10` -> paginate to `page=2` -> open detail -> click `Back to queue`.

| Metric | Budget |
| --- | --- |
| `GET /api/v1/auth/session` | `<= 1` |
| `GET /api/v1/staff/overview` | `<= 1` |
| `GET /api/v1/staff/restaurants` | `<= 4` (initial + filter + next + back) |
| `GET /api/v1/staff/restaurants/{id}` | `<= 1` |
| Total dashboard JSON read requests | `<= 7` |
| Duplicate concurrent in-flight reads | `0` |
| Max items in any queue response | `<= 50` |
| Max queue response bytes | `<= 32,768` B |
| Max detail response bytes | `<= 8,192` B |
| Max overview response bytes | `<= 16,384` B |
| Total JSON response bytes for journey | `<= 96,000` B |

Both `tests/queue-budget.test.mjs`, `backend/apps/accounts/tests/test_queue_budget.py`, and `e2e/identity-queue-budget.spec.ts` assert negative cases proving that overfetching (`> 50` items or oversized bytes), N+1 SQL queries, or duplicate in-flight requests fail the budget gate.

## CI Enforcement

`.github/workflows/queue-budget.yml` runs on every push and pull request:

1. `unit-budget`: runs `node --experimental-strip-types --test tests/queue-budget.test.mjs` and targeted `eslint`.
2. `django-budget`: runs `pytest` on `apps/accounts/tests/test_queue_budget.py` and `apps/accounts/tests/test_restaurants_queue_contract.py` against PostgreSQL 16.
3. `browser-budget`: runs `npm run build` and `npx playwright test -c playwright.identity.config.ts e2e/identity-queue-budget.spec.ts` against the disposable PostgreSQL-backed Django server, uploading the `queue-budget-report` JSON artifact.

## Local Verification Commands

```bash
# Pure JS/TS coalescing, isolation, invalidation & budget gate tests
node --experimental-strip-types --test tests/queue-budget.test.mjs

# Django HTTP, OpenAPI, byte growth & SQL query count budgets (requires PostgreSQL)
cd backend && uv run --locked pytest -q apps/accounts/tests/test_queue_budget.py apps/accounts/tests/test_restaurants_queue_contract.py

# Production browser journey budget (after npm run build)
npx playwright test -c playwright.identity.config.ts e2e/identity-queue-budget.spec.ts
```

The seeded production journey on Chromium made 7 reads (1 session, 1 overview, 4 queue, 1 detail) with 0 overlapping duplicates and 24,431 response bytes. The largest queue page contained 30 rows and 10,403 bytes.
