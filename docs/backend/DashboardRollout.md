# Dashboard Rollout and Reversibility Runbook

Tracking issue: **#125** (parent: **#121**). Cutover retirement issue: **#163**.

This document defines the screen-group rollout switch used to migrate legacy Django-rendered dashboard pages to Next.js safely and reversibly, without losing saved work or replaying mutations.

## Post-Retirement Status (#163)

All **36 legacy Django HTML templates** and the inline Python payment simulator HTML (`backend/apps/orders/hosted_simulator.py`) have been retired.

- `backend/django_html_legacy_exceptions.yaml` has `exceptions: []`.
- `backend/scripts/legacy_html_allowlist.json` has `templates: {}` and `python_html_calls: {}`.
- `backend/apps/accounts/rollout.py` redirects safe `GET`/`HEAD` browser navigations unconditionally to Next.js routes (ignoring `?legacy=1` and `DASHBOARD_ROLLOUT_GROUPS`), while preserving auth/MFA/scope checks, JSON/CSV/download responses, and `private, no-store` headers.
- Non-JSON legacy HTML form writes (`POST`/`PUT`/`PATCH`/`DELETE`) return HTTP `410` (`{"error": "legacy_html_retired"}`, `Cache-Control: no-store`) without mutating state or replaying.
- **Release recovery:** Because legacy Django HTML templates are retired, rollback is performed by redeploying the previous known-good Next.js / Django release (or reverting the release commit). Database schemas and shared PostgreSQL tables remain untouched during UI rollbacks.

## Configuration Syntax

Backend helper: `backend/apps/accounts/rollout.py`.
Frontend helper: `src/lib/rollout.ts`.

Setting / environment variable: **`DASHBOARD_ROLLOUT_GROUPS`**

- **Default:** unset or empty (`""`) — **every screen group is `off`**.
- **Selective enablement:** comma-separated group names (whitespace-trimmed, case-insensitive). Unknown names are ignored.
  ```bash
  DASHBOARD_ROLLOUT_GROUPS=onboarding,overview
  ```
- **Enable all groups:** `*` or `all`.
  ```bash
  DASHBOARD_ROLLOUT_GROUPS=*
  ```
- **Dynamic override in Django tests:** `active_rollout_groups()` reads `getattr(settings, "DASHBOARD_ROLLOUT_GROUPS", None)` first and falls back to `os.environ.get("DASHBOARD_ROLLOUT_GROUPS", "")` only when the Django setting is `None`. Setting `@override_settings(DASHBOARD_ROLLOUT_GROUPS="")` explicitly disables all groups even if the environment variable is set.
- `backend/config/settings.py` is intentionally not required to declare a hardcoded list of flags so toggling stays self-contained in environment/override config until cutover.

## Canonical Screen Groups

All 15 groups default to **`off`** until parity is verified for that group.

| Group | Default | Legacy Django Routes | Legacy Templates / HTML | Target Next.js Group | Migration Issues |
| --- | --- | --- | --- | --- | --- |
| `overview` | `off` | `/api/v1/staff/console` (landing / workspace switch) | `accounts/console_base.html` (shared nav) | `/admin` | #127 |
| `onboarding` | `off` | `/api/v1/staff/console` (GET queue & `?restaurant_id=<uuid>`) — **wired** | `accounts/console_queue.html`, `accounts/console_detail.html`, `accounts/console_fields.html` | `/admin/restaurants`, `/admin/restaurants/<uuid>` | #128, #131, #132, #133, #134 |
| `platform_admin` | `off` | `/api/v1/staff/console/admin`, `/api/v1/staff/console/support`, `/api/v1/staff/console/audit` — **wired** | `accounts/platform_admin.html`, `accounts/platform_support.html`, `accounts/platform_audit.html` | `/admin/staff`, `/admin/customers`, `/admin/audit` | #135, #136, #137 |
| `workspace` | `off` | `/api/v1/workspace/*` (menu, profile, team, hours, pause, orders, alerts, delivery, reviews, statements) | Shared console chrome / workspace APIs | `/workspace/*` | #138, #139, #140, #141 |
| `orders` | `off` | `/api/v1/staff/console/orders`, `/api/v1/staff/console/orders/<uuid>/timeline` | `orders/console_orders.html`, `orders/console_timeline.html`, `orders/case_report.html` | `/admin/orders` | #142 |
| `delivery` | `off` | `/api/v1/staff/console/dispatch`, `/api/v1/staff/console/delivery`, `/api/v1/staff/console/drivers` | `orders/dispatch.html`, `delivery/console.html`, `delivery/drivers.html`, `delivery/fleets.html` | `/admin/delivery`, `/admin/drivers` | #140, #143, #144 |
| `payments_ops` | `off` | `/api/v1/staff/console/payments`, `/api/v1/staff/console/refunds`, `/api/v1/staff/console/cash-reimbursements` | `orders/reconcile.html`, `orders/refunds.html`, `orders/refund_lines.html`, `orders/cash_reimbursements.html` | `/admin/payments`, `/admin/refunds` | #145, #146, #147 |
| `support` | `off` | `/api/v1/staff/console/cases`, `/api/v1/staff/console/cases/detail`, `/api/v1/staff/console/support-refunds`, `/api/v1/staff/console/finance-refunds` | `support/case_queue.html`, `support/case_detail.html`, `support/finance_requests.html`, `support/finance_review.html` | `/admin/support` | #148, #149, #150, #151 |
| `reports` | `off` | `/api/v1/staff/console/review-reports` | `reports/console.html` | `/admin/reports` | #152 |
| `promotions` | `off` | `/api/v1/staff/console/promotions`, `/api/v1/staff/console/promotions/usage`, `/api/v1/staff/console/banners` | `promotions/dashboard.html`, `promotions/monitor.html`, `promotions/banners.html` | `/admin/promotions`, `/admin/banners` | #121 / promotions |
| `finance_core` | `off` | `/api/v1/staff/console/ledger`, `/api/v1/staff/console/finance-history`, `/api/v1/staff/console/terms`, `/api/v1/staff/console/adjustments` | `finance/ledger.html`, `finance/history.html`, `finance/terms.html`, `finance/adjustments.html` | `/admin/finance/*` | #153, #154, #155 |
| `finance_reconcile` | `off` | `/api/v1/staff/console/handovers`, `/api/v1/staff/console/provider` | `finance/handovers.html`, `finance/provider.html` | `/admin/finance/reconcile/*` | #156, #157 |
| `finance_settlement` | `off` | `/api/v1/staff/console/batches`, `/api/v1/staff/console/payouts` | `finance/batches.html`, `finance/payouts.html` | `/admin/finance/settlements/*` | #158, #159 |
| `finance_reports` | `off` | `/api/v1/workspace/statements`, `/api/v1/staff/console/performance`, `/api/v1/staff/console/promotions/orders` | `finance/statements.html`, `finance/performance.html` | `/admin/finance/reports/*`, `/workspace/statements` | #160, #161 |
| `payment_simulator` | `off` | `/api/v1/payments/simulator/<uuid:attempt_id>` | Python-generated HTML in `backend/apps/orders/hosted_simulator.py` | `(payment)` simulator route | #162 |

## Safety Guarantees

For a fallback rehearsal, add `legacy=1` to a legacy GET URL. This skips the redirect after Django checks the session and permissions. It does not change write handling.

1. **Auth, MFA, and capabilities run before redirect.** In `restaurant_console`, `console_denial(request, "operations")` and `restaurant_id` validation run first. Unauthenticated callers receive `401`, unauthorized / no-MFA / native Bearer callers receive `403`, and invalid/missing UUIDs receive `404` regardless of flag state.
2. **Read-only redirects only.** `maybe_redirect_console` redirects only `GET` and `HEAD`. `POST`, `PUT`, `PATCH`, and `DELETE` are never redirected or replayed; mutations execute identically in both modes.
3. **JSON and CSV clients are never redirected.** Requests with `?format=json`, `?format=csv`, or `Accept` containing `application/json` or `text/csv` (without `text/html`) bypass redirects. The web proxy uses manual redirect handling and accepts only explicitly mapped read destinations.
4. **Open-redirect and traversal protection.** Both `backend/apps/accounts/rollout.py` and `src/lib/rollout.ts` accept only relative paths starting with a single `/` (rejecting `//`, `\`, schemes, ASCII control characters, and `..` path segments).
5. **Query allowlisting and PII stripping.** Only explicit per-route non-sensitive query parameters are forwarded (for `onboarding` queue: `state`, `page`; for `onboarding` detail: none). Defense-in-depth blocks `email`, `phone`, `token`, `csrfmiddlewaretoken`, `password`, `secret`, `otp`, `totp`, `code`, `authorization`, `cookie`, `session`, `bb_session`, `grant_id`, `next`, `redirect`, and `return_to`.
6. **Private cache and security headers on `302` redirects:**
   - `Cache-Control: private, no-store`
   - `Vary: Accept, Cookie`
   - `X-Content-Type-Options: nosniff`
   - `Referrer-Policy: same-origin`

## Rollout Checks (Before Enabling a Group)

1. Confirm all migration issues for the group have parity sign-off and automated tests passing in both AR (RTL) and EN (LTR), light and dark themes, and phone/tablet/desktop viewports.
2. Verify `backend/apps/accounts/tests/test_rollout.py` (or the group's equivalent test) covers:
   - Default `off` renders the legacy page.
   - Flag `on` redirects valid `GET` deep links to the Next.js route with only allowlisted query params and `private, no-store`.
   - `401`/`403` denials run before redirect for anonymous, wrong-role, no-MFA, and native Bearer callers.
   - `?format=json`, `?format=csv`, and `Accept: application/json` never redirect.
   - Write-then-toggle: create/update in legacy mode, toggle `on`, read once in Next.js, send a `POST` with flag `on` (no redirect/replay), toggle `off`, verify legacy reads the exact same single record with zero duplicate rows.
3. Verify `tests/rollout.test.mjs` passes (`node --experimental-strip-types --test tests/rollout.test.mjs`).
4. Confirm Django PostgreSQL suite, OpenAPI contract checks (`npm run api:check`), and the group's Playwright journeys pass.
5. Keep the legacy route active and reachable while monitoring the canary.

## Rollback Triggers

Immediately remove the affected group from `DASHBOARD_ROLLOUT_GROUPS` if any of the following occur:

- Unexpected `401`/`403` denials for authorized MFA-verified users, or any session/workspace identity drift.
- Any `302` redirect observed on a `POST`/`PUT`/`PATCH`/`DELETE`, or on a JSON/CSV API request.
- Duplicate database records, stale-revision conflicts caused by double submits, or lost edits.
- Broken deep links, missing/corrupted query parameters, or any unsafe/unexpected `Location` header.
- Elevated `5xx` error rates, proxy `503` responses, or latency regressions beyond group budgets.
- AR/EN directional layout defects, unreadable money/reference formatting, or broken keyboard/modal accessibility.
- Cross-user caching or missing `private, no-store` / `Vary: Accept, Cookie` headers on redirected responses.

## Recovery Steps

1. Remove the affected group token from `DASHBOARD_ROLLOUT_GROUPS` (or set it to `""` to revert all groups to legacy mode) and reload application configuration. Do **not** roll back database migrations or drop saved records—both interfaces share the same PostgreSQL tables and transactional services.
2. Verify `/api/v1/staff/console` (or the affected legacy endpoint) serves `200 text/html` with `Cache-Control: no-store` and `frame-ancestors 'none'`.
3. Spot-check the most recently edited record(s) in the legacy view to confirm data written during the rollout is visible once, with no duplicates and intact audit entries (`/api/v1/staff/console/audit`).
4. Check the web proxy for rejected redirects (503) and confirm that API requests ask for JSON.
5. Fix the root cause, add a regression test covering the failure mode, and re-run the Rollout Checks above before re-enabling the group.

## Cutover Retirement Inventory (#163)

Once every group passes parity verification and #163 cuts over permanently:

### Temporary Rollout Flags & Helpers to Retire
- `DASHBOARD_ROLLOUT_GROUPS` environment variable and Django override setting.
- Temporary flag-gating in `backend/apps/accounts/rollout.py` — replace with unconditional safe GET-only redirects for bookmarked legacy URLs, and reject legacy HTML form writes without replay (preserving JSON, CSV downloads, provider callbacks, and native Flutter APIs).
- Legacy fallback branching in `src/lib/rollout.ts` once all internal links point permanently to Next.js routes.

### Legacy HTML Templates to Remove (36 files across `backend/apps/*/templates/`)
- `accounts/` (7): `console_base.html`, `console_detail.html`, `console_fields.html`, `console_queue.html`, `platform_admin.html`, `platform_audit.html`, `platform_support.html`
- `delivery/` (3): `console.html`, `drivers.html`, `fleets.html`
- `finance/` (10): `adjustments.html`, `batches.html`, `handovers.html`, `history.html`, `ledger.html`, `payouts.html`, `performance.html`, `provider.html`, `statements.html`, `terms.html`
- `orders/` (8): `case_report.html`, `cash_reimbursements.html`, `console_orders.html`, `console_timeline.html`, `dispatch.html`, `reconcile.html`, `refund_lines.html`, `refunds.html`
- `promotions/` (3): `banners.html`, `dashboard.html`, `monitor.html`
- `reports/` (1): `console.html`
- `support/` (4): `case_detail.html`, `case_queue.html`, `finance_requests.html`, `finance_review.html`

### Inline Python HTML & Temporary CI Exceptions (#124) to Remove
- Python-generated HTML in `backend/apps/orders/hosted_simulator.py` (retired with #162).
- Every temporary allowlist exception registered in the CI product-HTML guard (#124) for the 36 templates above and `hosted_simulator.py`. Check both backend/django_html_legacy_exceptions.yaml and backend/scripts/legacy_html_allowlist.json.

### Runtime Switches to **Keep** (NOT rollout flags)
Do **not** remove these operational product switches during #163:
- `PLATFORM_DRIVERS_ENABLED`
- `MERCHANT_DRIVERS_ENABLED`
- `CASH_ON_DELIVERY_ENABLED`
- `PROMOTIONS_ENABLED`
- `PAYMENT_SANDBOX_APPROVED`
