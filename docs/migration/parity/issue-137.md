# Migration Parity Checklist — Ticket #137 (Support Customer Lookup)

Parent epic: **#121**
Rollout group: **`platform_admin`** (`DASHBOARD_ROLLOUT_GROUPS=platform_admin`, default **`off`**)
Legacy HTML retained until cutover **#163**.

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Deferral |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform header, RTL/LTR/theme chrome, capability-gated navigation | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` |
| `backend/apps/accounts/templates/accounts/platform_support.html` | Exact customer ID or email lookup form (`POST`, `autocomplete="off"`, CSRF + `grant_id`) and masked result panel (`#id`, Active/Suspended badge, `masked_email`, `masked_phone`) | `/admin/customers` (`src/app/(dashboard)/admin/customers/page.tsx` + `customer-lookup.tsx`) calling `POST /api/v1/staff/customer-lookup` via generated `openapi-fetch` client |
| `backend/apps/accounts/platform.py` (`support`) | Authorized lookup against verified, non-closed `customer` grants; masks email (`email[:1] + "***@***"`) and phone (`"***" + digits[-2:]` or `"—"`); writes `OperatorEvent` (`customer_lookup`) with status `200`, `400`, or `404` and no raw PII | `backend/apps/accounts/customer_lookup_api.py` (`POST /api/v1/staff/customer-lookup`) reusing `_identifier`, `account_email`, `console_denial`, and `audit.record` with identical query, masking, and audit semantics |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, `grant.support=True`, matching `grant_id` in the POST body, valid `X-CSRFToken`, and optional matching `X-Identity-ID`.
- **Denied:**
  - Unauthenticated, expired/revoked session, revoked grant, closed/unverified user, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - Customer, restaurant, driver, unverified MFA platform session, `can_manage`-only, `operations`-only, `finance`-only, native `Bearer` session, or missing/mismatched `grant_id`: **`403 {"error": "forbidden"}`** (note: `can_manage` does **not** imply `support`, matching `platform.py`).
  - Missing or invalid CSRF token on cookie session: **`403`** from Django `csrf_protect`.
  - Non-`POST` methods (`GET`, `PUT`, `PATCH`, `DELETE`): **`405 {"error": "method_not_allowed"}`**.
  - All JSON responses carry **`Cache-Control: private, no-store`**.
- **Flutter/native compatibility:** Existing `/auth/session`, customer, restaurant, driver, and native APIs are untouched. Native `Bearer` tokens are rejected `403` on this browser-only endpoint.

## Reads, Actions, Filters, and Outputs

| Operation | Endpoint | Auth / Checks | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| Customer lookup | `POST /api/v1/staff/customer-lookup` | `console_denial(request, "support")` (`require_scope` + `csrf_protect`, `@transaction.atomic`) | JSON body `{ grant_id: integer \| string, query: string }` (`additionalProperties: false`, no URL query params, trimmed `query` 1..254 chars; exact positive 32-bit int customer ID or valid email) | `{ customer_id, active, masked_email, masked_phone }` (never returns `name`, full `email`, full `phone`, passwords, tokens, session IDs, or grant internals) | `400` (`invalid`, `invalid_query`), `401` (`unauthorized`), `403` (`forbidden` / CSRF), `404` (`not_found`), `405` (`method_not_allowed`), `409` (`retry`), `413` (`too_large`) |

### Search & Masking Semantics (Exact Parity with `platform.py`)

- Exact match only against `User.objects.only("email", "phone", "is_active").filter(grants__role="customer", grants__active=True, closed_at=None, is_verified=True)`.
- Suspended customers (`is_active=False`) remain discoverable and return `active: false`.
- Partial/ambiguous queries (e.g. `"pat"`, `"@example.com"`, `"12 34"`, blank string, non-string, >254 chars, `0`, negative, `>= 2**31`) return `400 {"error": "invalid_query"}` and record `OperatorEvent(action="customer_lookup", status=400, target_user_id=None)`.
- Missing, non-customer (e.g. platform-only agent), unverified, closed, or inactive-customer-grant targets return `404 {"error": "not_found"}` and record `OperatorEvent(action="customer_lookup", status=404, target_user_id=None)`.
- Match returns `200` with `masked_email = email[:1] + "***@***"` and `masked_phone = "***" + digits[-2:] if len(digits) > 2 else "—"` and records `OperatorEvent(action="customer_lookup", status=200, target_user_id=customer.pk)`.
- No email, phone, name, or raw search query is written to `OperatorEvent`.

### Never Redirected or Replayed

- Lookup is a `POST` action with audit side effects; it is **never** performed via `GET`, **never** cached, and **never** automatically redirected or replayed across rollout toggles.
- `src/app/(dashboard)/admin/customers/` submits strictly via `POST /api/v1/staff/customer-lookup`, never encodes `query` or result values into the URL, query string, hash, `localStorage`, or `sessionStorage`, and scrubs any accidental incoming query parameters from the browser location on mount.

## Incoming Links and Safe Deep-Link Preservation

- `/admin` overview card and sidebar link (`customers` section in `backend/apps/accounts/overview.py`, group `platform_admin`) resolve via `resolveConsoleHref("platform_admin", rollout_groups, "/admin/customers", "/api/v1/staff/console/support")`.
- Back navigation from `/admin/customers` returns to `/admin` without appending any search context.
- Legacy fallback link `<a href="/api/v1/staff/console/support">` stays available on `/admin/customers` as a full-page link until cutover `#163`.
- Route for `GET /api/v1/staff/console/support` redirect (when `platform_admin` is active) must pass **zero** `allowed_params` so no sensitive query value is ever forwarded to `/admin/customers`; `POST /api/v1/staff/console/support` must **never** be redirected or replayed.
- Session-expiry (`401`) redirects always pass clean `returnTo=/admin/customers` (no query string).

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console/support` serves legacy HTML (`200 text/html`), `/admin` links to `/api/v1/staff/console/support`, and `/admin/customers` remains directly usable when authorized.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=platform_admin`): redirect sends `GET`/`HEAD` HTML navigations on `/api/v1/staff/console/support` to `/admin/customers` with zero query params and private headers (`Cache-Control: private, no-store`, `Vary: Accept, Cookie`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`); `POST` continues to hit legacy `platform.support` untouched.
- Revert by removing `platform_admin` from `DASHBOARD_ROLLOUT_GROUPS` (no DB rollback required).

## Acceptance Tests

- Django PostgreSQL + OpenAPI contract suite: `backend/apps/accounts/tests/test_customer_lookup_contract.py` (exact ID & case-insensitive email match, suspended customer, masking parity including short phone `"—"`, non-PII `OperatorEvent` audit records for `200`/`400`/`404`, partial/ambiguous/empty/oversized/non-string/URL-query rejections, `401`/`403` scope + `can_manage`-only denied + MFA + native Bearer + wrong/missing `grant_id` + `enforce_csrf_checks=True`, `405` non-POST, private `no-store`, HTML substitution rejection).
- Playwright end-to-end suite: `e2e/identity-customer_lookup.spec.ts` (exact ID & email match, suspended badge, ambiguous/invalid alert, empty/404 status, query scrubbing from shared URLs, reload clears sensitive result safely, bounded single POST + CSRF per search with zero auto-lookup on mount, retry state on transient 503, restricted `can_manage`-only/operations-only denied, AR/EN + light/dark + 390/768/1440 zero horizontal overflow, keyboard focus & touch targets).
