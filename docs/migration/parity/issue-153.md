# Migration Parity Checklist — Ticket #153 (Trace Ledger Entries and Financial History)

Parent epic: **#121**
Rollout group: **`finance_core`** (`DASHBOARD_ROLLOUT_GROUPS=finance_core`, default **`off`**)
Legacy HTML retained until cutover **#163**.

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Reuse |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform header, RTL/LTR/theme chrome, capability-gated navigation | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` |
| `backend/apps/finance/templates/finance/ledger.html` | Filter form (`reference`, `restaurant_id`, `currency`, `kind`), totals-by-currency table, paginated ledger entries table (25/page), held unposted deliveries table (max 50), links to order/payment timelines, `JSON` download link | `/admin/finance/ledger` (`src/app/(dashboard)/admin/finance/ledger/page.tsx`, `src/app/(dashboard)/admin/finance/ledger/ledger-view.tsx`) |
| `backend/apps/finance/templates/finance/history.html` | Order header (`reference`, `total`, `currency`), `#order` event history list, `#payments` payment method/status + payment events + cash reimbursements list | `/admin/finance/history` (`src/app/(dashboard)/admin/finance/history/page.tsx`, `src/app/(dashboard)/admin/finance/history/history-view.tsx`) |
| `backend/apps/finance/ledger_views.py` (`ledger_console`) | Browser-only MFA-verified `finance` guard, query validation, `LedgerEntry` pagination, `_totals_by_currency`, held orders query, HTML + `?format=json` | `GET /api/v1/staff/ledger` and `GET /api/v1/staff/ledger/export` (`backend/apps/finance/ledger_history_api.py`) **reusing `console_denial("finance")`, `ledger_views._totals_by_currency`, `ledger_views._parse_uuid`, `ledger_views._single`, `ledger.serialize_entry`, and `ledger.serialize_held_order` directly without editing `ledger.py` or `ledger_views.py`** |
| `backend/apps/finance/ledger_views.py` (`history`) | Browser-only MFA-verified `finance` OR `provider_reconcile` guard, `order` UUID lookup, `order.events`, `PaymentEvent`, and `order.cash_reimbursements` | `GET /api/v1/staff/finance-history` (`backend/apps/finance/ledger_history_api.py`) **reusing `console_denial("finance")` / `console_denial("provider_reconcile")` directly** |
| `GET /api/v1/staff/console/ledger?format=json` | Existing downloadable JSON ledger output | Retained untouched; linked as legacy JSON output alongside `GET /api/v1/staff/ledger/export` (`Content-Disposition: attachment`) |

## Roles, Workspaces, and Access Control

- **`GET /api/v1/staff/ledger` & `GET /api/v1/staff/ledger/export` (`/admin/finance/ledger`):**
  - **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, and `finance=True` (`console_denial(request, "finance")`).
  - **Denied (`401`):** Missing/expired/revoked session, revoked grant, or mismatched `X-Identity-ID`.
  - **Denied (`403`):** Customer, restaurant owner/manager/kitchen, driver, unverified MFA platform session, native `Bearer` session, `provider_reconcile`-only, `operations`-only, `support`-only, `can_manage`-only, `cashier`-only.
- **`GET /api/v1/staff/finance-history` (`/admin/finance/history`):**
  - **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, and **either** `finance=True` **or** `provider_reconcile=True`.
  - **Denied (`401`):** Missing/expired/revoked session, revoked grant, or mismatched `X-Identity-ID`.
  - **Denied (`403`):** Customer, restaurant staff, driver, unverified MFA platform session, native `Bearer` session, `operations`-only, `support`-only, `can_manage`-only, `cashier`-only.
  - Authorization runs **before** UUID parsing or database lookup so inaccessible callers cannot probe order IDs or reveal other accounts.
  - For `provider_reconcile`-only users, `can_view_ledger` is `false` and `links.ledger_order` / `links.legacy_ledger_order` are `null`.
- **Cache & headers:** All JSON responses carry `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`. Export responses add `Content-Disposition: attachment; filename="ledger.json"` (or sanitized `ledger-<REFERENCE>.json`) only on `200`.
  - `ledger_history-agent@example.test`: verified user, active `platform` grant with `finance=True` (`can_manage=False`, `operations=False`, `support=False`, `provider_reconcile=False`).
  - `ledger_history-restricted@example.test`: verified user, active `platform` grant with `operations=True` only (`finance=False`, `provider_reconcile=False`, `can_manage=False`, `support=False`).
- **Flutter/native compatibility:** Existing native APIs, `/auth/*`, and `/api/v1/workspace/statements` CSV exports are untouched. Native `Bearer` requests to `/api/v1/staff/ledger`, `/api/v1/staff/ledger/export`, and `/api/v1/staff/finance-history` return `403`.

## Privacy and Minimal Exposure

- Ledger endpoints reuse `serialize_entry` and `serialize_held_order` (no customer/driver emails, phones, or addresses).
- Finance history endpoint omits actor emails, customer contact info, destination addresses, full payment attempt UUIDs (returns `attempt_suffix` and `masked_reference`), provider session URLs, refund evidence text, and `OrderEvent.metadata`.
- Order reference in export `Content-Disposition` filename is validated against `^[A-Z0-9-]{1,24}$`; otherwise defaults to `ledger.json`.

## Reads, Filters, Paging, and Outputs

| Operation | Endpoint | Auth | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| Ledger trace | `GET /api/v1/staff/ledger` | `console_denial("finance")` | Query: `reference` (max 24, uppercased), `order_id` (UUID), `restaurant_id` (UUID), `currency` (`^[A-Z]{3}$`), `kind` (`sale \| refund \| adjustment`), `page` (`1..10000`, default `1`), `page_size` (`1..50`, default `25`); rejects unknown, duplicate, or NUL params | `StaffLedgerResponse`: `filters`, `totals_by_currency` (exact Decimal `.2f` strings per currency), `entries` (ordered `posted_at, id`), `held_orders` (max 50, ordered `-updated_at, id`, only when `kind` is empty or `sale`), `held_orders_truncated`, `page`, `page_size`, `total_count`, `total_pages`, `has_next`, `has_previous`, `legacy_console_url`, `legacy_json_url`, `export_url` | `400` (`invalid`), `401`, `403`, `405` |
| Ledger JSON download | `GET /api/v1/staff/ledger/export` | `console_denial("finance")` | Same query params and validation as `GET /api/v1/staff/ledger` | Same `StaffLedgerResponse` JSON body with `Content-Type: application/json` and `Content-Disposition: attachment; filename="ledger*.json"` | `400` (`invalid`), `401`, `403`, `405` |
| Financial order history | `GET /api/v1/staff/finance-history` | `console_denial("finance")` OR `console_denial("provider_reconcile")` | Query: `order` (required UUID); rejects unknown, duplicate, or NUL params | `StaffFinanceHistoryResponse`: `order` (exact Decimal `.2f` `subtotal`, `fee`, `discount`, `total`), `order_events` (max 200, ordered `created_at, pk`), `order_events_truncated`, `payment_events` (max 200, ordered `created_at, pk`, exact Decimal `.2f` amount), `payment_events_truncated`, `cash_reimbursements` (max 100, ordered `created_at, pk`, exact Decimal `.2f` amount), `cash_reimbursements_truncated`, `can_view_ledger`, `links` | `400` (`invalid`), `401`, `403`, `404` (`order_not_found`), `405` |

## Actions, Side Effects, and Never-Replay Rules

- All #153 endpoints are strictly **read-only (`GET` only)** — no writes, no accounting or payment rule changes, no database migrations.
- Non-GET methods (`POST`, `PUT`, `PATCH`, `DELETE`) return `405 {"error": "method_not_allowed"}` and are never redirected or replayed.
- No CSRF prefetch occurs on page load or filter changes.
- In-app export download runs only on explicit user click using `fetch` with `X-Identity-ID` and `credentials: "same-origin"`, surfacing `401`/`403`/`400`/`5xx` inline without auto-retry.

## Incoming Links and Safe GET Context

- `/admin` overview (`backend/apps/accounts/overview.py`) already registers:
  - `ledger` (`group: "finance_core"`, `href: "/admin/finance/ledger"`, `legacy_href: "/api/v1/staff/console/ledger"`, requires `finance`)
  - `finance_history` (`group: "finance_core"`, `href: "/admin/finance/history"`, `legacy_href: "/api/v1/staff/console/finance-history"`, requires `finance` or `provider_reconcile`)
  - `backend/apps/accounts/templates/accounts/console_base.html:73` (`/api/v1/staff/console/ledger`)
  - `backend/apps/finance/ledger.py:32-34` (`order_links`: `order_timeline`, `payment_timeline`, `ledger_order`) — **preserved verbatim per #153 scope**
  - `backend/apps/orders/refunds_api.py:333,452-453`
  - `src/app/(dashboard)/admin/refunds/refunds-console.tsx:892`
- Safe GET context preserved across deep links, reloads, and `/sign-in?returnTo=...`:
  - `/admin/finance/ledger`: `reference`, `order_id`, `restaurant_id`, `currency`, `kind`, `page`, `page_size`
  - `/admin/finance/history`: `order` (plus `#order` / `#payments` hash anchor)
- Sensitive params (`email`, `phone`, `token`, `password`, `grant_id`, `next`, `redirect`, etc.) are stripped by `dashboardPathFromLocation` / `resolveDashboardReturnTo`.

## Missing Parity / Limitations

- Legacy `finance/ledger.html` uses fixed 25 rows/page and `Paginator.get_page` clamping; the new API validates `page` (`1..10000`) and `page_size` (`1..50`, default `25`) strictly (`400 invalid`) for predictable paging.
- Legacy `finance/ledger.html` links directly to `/api/v1/staff/console/ledger?format=json&...` (inline JSON); the new UI retains that link and adds `/api/v1/staff/ledger/export` (`Content-Disposition: attachment`).
- Legacy `ledger.py` `order_links()` continues emitting legacy `/api/v1/staff/console/...` URLs (no edits to ledger core); the new Next.js UI renders internal links to `/admin/finance/history?order=<id>#order|payments` and `/admin/finance/ledger?reference=<ref>` while also exposing a link to the legacy console.
- No CSV export exists on legacy `ledger` or `finance-history` (CSV statements live in `backend/apps/finance/statements.py` under `/api/v1/workspace/statements`, ticket #160).

## Acceptance Tests

- Django + PostgreSQL + OpenAPI contract suite: `backend/apps/finance/tests/test_ledger_history_contract.py` (imports `SPEC` from `apps.catalog.tests.api.helpers`).
- Playwright E2E suite: `e2e/identity-ledger_history.spec.ts`.
- Existing regression suites: `backend/apps/finance/tests/test_94.py`, `backend/apps/finance/tests/test_96.py`, `backend/apps/finance/tests/test_97.py`.
