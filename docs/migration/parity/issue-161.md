# Migration Parity Checklist — Ticket #161 (Filter Financial Performance Reports)

Parent epic: **#121**
Rollout group: **`finance_reports`** (`DASHBOARD_ROLLOUT_GROUPS=finance_reports`, default **`off`**)
Legacy HTML retained until cutover **#163**.

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Reuse |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform header, RTL/LTR/theme chrome, capability-gated navigation | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` |
| `backend/apps/finance/templates/finance/performance.html` | UTC period/currency/restaurant/reference filter bar, JSON link, totals-by-currency summary table, restaurant comparison table with drill-down links, exceptions table, restaurant orders drill-down, order drill-down (summary, order timeline, payment events, ledger entries) | `/admin/finance/reports` (`src/app/(dashboard)/admin/finance/reports/page.tsx`, `performance-reports.tsx`, `performance-reports.module.css`) |
| `backend/apps/finance/performance.py` (`performance_console`) | Browser-only MFA-verified `can_manage` (`admin`) guard, `_parse_filters`, `_resolve_scope`, `_build_report`, `_build_order_detail`, `_paid_out_by_key`, `_serialize_bucket`, `_EXCEPTION_LABELS`, `_HOLD_LABELS` | `GET /api/v1/staff/performance` and `GET /api/v1/staff/performance/export` (`backend/apps/finance/performance_api.py`) **reusing existing helpers directly with zero changes to `performance.py`, legacy HTML, models, or accounting/payment rules** |
| `backend/apps/finance/ledger.py` (`order_links`) | Cross-links from order drill-down to order timeline, payment timeline, and ledger order view | Preserved inside `order_detail.links` alongside `restaurant_drilldown`, plus UI links to migrated `/admin/finance/history` and `/admin/finance/ledger` when rollout-enabled |
| `backend/apps/finance/tests/test_101.py` | Authoritative PostgreSQL HTTP tests for legacy HTML/JSON performance report | Preserved untouched as regression baseline |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, `native=False`, and **`can_manage=True`** (`console_denial(request, "admin")`).
- **Denied:**
  - Unauthenticated, expired/revoked session, revoked grant, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - Customer, restaurant owner/manager/kitchen, driver, `operations`-only, `support`-only, `finance`-only, `cashier`-only, `provider_reconcile`-only, `settlement_prepare`/`settlement_review`-only, `payout_record`/`payout_reconcile`-only, unverified MFA platform session (`mfa_verified=False`), or native `Bearer` session: **`403 {"error": "forbidden"}`**.
  - Non-`GET` methods (`POST`, `PUT`, `DELETE`, `PATCH`): **`405 {"error": "method_not_allowed"}`** (read-only surface; no CSRF-mutating writes).
  - All JSON responses (including `400`, `401`, `403`, `404`, `405`) carry **`Cache-Control: private, no-store`** and **`X-Content-Type-Options: nosniff`**.
  - Error and denial responses on `/export` never attach `Content-Disposition`.
  - `performance-agent@example.test`: verified user, active `platform` grant with **`can_manage=True`** (`operations=False`, `support=False`, `finance=False`, `cashier=False`, `provider_reconcile=False`), password `BB02_PASSWORD` (MFA enrolled on first run).
  - `performance-restricted@example.test`: verified user, active `platform` grant with **`can_manage=False`** and `finance=True` (`operations=False`, `support=False`), password `BB02_PASSWORD` (verifies `finance`-only managers cannot inspect `can_manage` performance reports or exports).
- **Flutter/native compatibility:** Existing `/auth/*`, customer, restaurant, driver, and payment endpoints are untouched. Native `Bearer` requests to `/api/v1/staff/performance` and `/api/v1/staff/performance/export` are rejected with `403`.

## Reads, Actions, Filters, and Outputs

| Operation | Endpoint | Auth | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| Read filtered financial performance report | `GET /api/v1/staff/performance` | `console_denial("admin")` (`can_manage`) | Query (all optional, single-valued, no unknown keys): `start` (UTC ISO or `YYYY-MM-DD`), `end` (UTC ISO or `YYYY-MM-DD`), `currency` (`^[A-Z]{3}$`), `restaurant_id` (UUID), `order_id` (UUID), `reference` (max 24 chars, uppercased) | `{ period, filters, rows, totals_by_currency, exceptions, restaurant_detail?, order_detail?, restaurants, currencies, legacy_url, legacy_json_url, export_url }` — **keeps currencies strictly separate**; zero customer/driver PII or `payment_url` | `400` (`invalid`), `401` (`unauthorized`), `403` (`forbidden`), `404` (`not_found`), `405` (`method_not_allowed`) |
| Export filtered financial performance report as JSON attachment | `GET /api/v1/staff/performance/export` | `console_denial("admin")` (`can_manage`) | Identical allowlisted query parameters as `GET /api/v1/staff/performance` | Identical JSON payload as `GET /api/v1/staff/performance`, plus `Content-Disposition: attachment; filename="performance-<sanitized-scope>.json"` | `400`, `401`, `403`, `404`, `405` (no `Content-Disposition` on errors) |

### Validation & Boundary Rules

- Default period when both `start` and `end` are omitted: current UTC calendar month `[YYYY-MM-01T00:00:00+00:00, next-month-01T00:00:00+00:00)`.
- Only `start` given: `end = start + 30 days`. Only `end` given: `start = end - 30 days`.
- `start >= end`, naive datetime without offset, overflow boundary (`9999-12-31`, `0001-01-01T00:00:00+12:00`), lowercase/invalid currency, malformed UUID, duplicate query parameter, unknown query parameter (including `format` or `page`), NUL byte, or `reference` > 24 chars return `400 {"error": "invalid"}`.
- Unknown `restaurant_id`, unknown `order_id`, unknown `reference`, cross-restaurant mismatch (`restaurant_id` vs `order_id`/`reference`), mismatched `order_id` vs `reference`, or `currency` differing from the resolved order's currency return `404 {"error": "not_found"}`.
- Empty periods return `200` with `rows: []`, `totals_by_currency: {}`, `exceptions: []`.
- Scope restrictions apply identically to direct queries, drill-downs, and `/export`.

### Privacy Guarantees

- No customer email, phone, address, driver identity, payment token, or `payment_url` is returned in JSON or exported attachments.
- Restaurant selector options contain only `{ id, slug, name: { en, ar } }`.

## Actions, Side Effects, and Never-Replay Rules

- **Strictly read-only surface:** zero `POST`/`PUT`/`PATCH`/`DELETE` routes, zero database mutations, zero migrations, zero accounting or payment rule changes.
- Rapid filter changes abort stale in-flight requests and coalesce duplicate `(scopeKey, resourceKey)` reads via `reads.read(scopeKey, resourceKey, signal => ..., controller.signal)` with a request-version guard so stale responses can never overwrite newer filter state.
- Export downloads use same-origin `GET /api/v1/staff/performance/export?...` with `X-Identity-ID` and `credentials: "same-origin"` (no CSRF token fetch needed because the surface is strictly `GET`).

## Incoming Links and Safe GET Context

- Already registered in `backend/apps/accounts/overview.py`:
  - `key: "performance"`, `group: "finance_reports"`, `href: "/admin/finance/reports"`, `legacy_href: "/api/v1/staff/console/performance"`, gated by `can_manage`.
- Already registered in `src/components/dashboard/admin-sections.ts` (`performance`).
- `/admin/finance/reports` preserves safe GET filter params (`start`, `end`, `currency`, `restaurant_id`, `order_id`, `reference`) across reloads, drill-downs, back navigation, and `/sign-in?returnTo=...` redirects (sensitive params dropped by `resolveDashboardReturnTo`).
- Drill-down links:
  - Row restaurant drill-down -> `/admin/finance/reports?start=...&end=...&currency=...&restaurant_id=...`
  - Exception / restaurant order drill-down -> `/admin/finance/reports?start=...&end=...&currency=...&restaurant_id=...&order_id=...`
  - Back to all restaurants -> `/admin/finance/reports?start=...&end=...&currency=...`
  - Legacy fallback HTML link -> `/api/v1/staff/console/performance?...` (preserving safe filter context)
  - Legacy JSON comparison link -> `/api/v1/staff/console/performance?...&format=json` (preserving safe filter context)
  - Order detail cross-links: legacy `order_timeline`, `payment_timeline`, `ledger_order` from `order_detail.links`, plus `restaurant_drilldown` mapped to `/admin/finance/reports`.
  - Include `path("", include("apps.finance.performance_api"))` in `backend/apps/finance/urls.py` or `path("api/v1/", include("apps.finance.performance_api"))` in `backend/config/urls.py`.
  - Add `/api/v1/staff/console/performance` → `/admin/finance/reports` to `allowedConsoleRedirect` in `src/app/api/v1/[...path]/route.ts`, allowlisting only safe GET params: `start`, `end`, `currency`, `restaurant_id`, `order_id`, `reference`.
  - Add `maybe_redirect_console(request, "finance_reports", "/admin/finance/reports", allowed_params=("start", "end", "currency", "restaurant_id", "order_id", "reference"))` on `GET` only in `backend/apps/finance/performance.py` after `console_denial` (leaving `?format=json`, `Accept: application/json`, and `?legacy=1` untouched).

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console/performance` serves legacy HTML (`200 text/html`), `/admin` links to `/api/v1/staff/console/performance`, and `/admin/finance/reports` works directly when authorized.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=finance_reports`): safe `GET`/`HEAD` HTML requests to `/api/v1/staff/console/performance` redirect (`302`, `Cache-Control: private, no-store`, `Vary: Accept, Cookie`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`) to `/admin/finance/reports` preserving allowlisted GET params; `?format=json`, `Accept: application/json`, and `?legacy=1` never redirect.
- Rollback: remove `finance_reports` from `DASHBOARD_ROLLOUT_GROUPS` (no DB rollback; zero migrations).

## Missing Parity / Integration Notes

- `backend/apps/finance/performance_api.py` must be wired under `/api/v1/`.
- `order_detail.links` returned by `performance._build_order_detail` still points to legacy `/api/v1/staff/console/finance-history` and `/api/v1/staff/console/ledger`; rollout-aware navigation handles redirects when `finance_core` is enabled.

## Acceptance Tests

- Django + PostgreSQL + OpenAPI contract suite: `backend/apps/finance/tests/test_performance_contract.py` (imports `SPEC` from `apps.catalog.tests.api.helpers`).
- Playwright E2E suite: `e2e/identity-dashboard-actions.spec.ts` (uses `performance-agent@example.test` and `performance-restricted@example.test`, verifies reload persistence, empty period, rapid filter changes with bounded requests, export parity, AR/EN × light/dark × phone/tablet/desktop visual checks, keyboard focus, touch targets, denied state, and retry state).
