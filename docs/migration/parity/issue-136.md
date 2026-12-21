# Migration Parity Checklist — Ticket #136 (Platform Audit History)

Parent epic: **#121**
Rollout group: **`platform_admin`** (`DASHBOARD_ROLLOUT_GROUPS=platform_admin`, default **`off`**)
Legacy HTML retained until cutover **#163**.

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Deferral |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform header, RTL/LTR/theme chrome, capability-gated navigation | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` |
| `backend/apps/accounts/templates/accounts/platform_audit.html` | Read-only audit history table (`OperatorEvent`, 30/page, `page` query param, event action/timestamp/HTTP status, actor ID, target IDs, before/after dicts, reason) | `/admin/audit` (`src/app/(dashboard)/admin/audit/page.tsx` + `src/app/(dashboard)/admin/audit/audit-history.tsx`) consuming `GET /api/v1/staff/audit` via `openapi-fetch` generated client |
| `backend/apps/accounts/platform.py` (`history`) | `GET /api/v1/staff/console/audit` rendering `platform_audit.html` gated by `console_denial("admin")` | Read-only JSON endpoint `GET /api/v1/staff/audit` in `backend/apps/accounts/audit_api.py`; coordinator wires `urls.py` and `maybe_redirect_console` in `platform.py` |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, and `can_manage=True` (`console_denial(request, "admin")`).
- **Denied:**
  - Unauthenticated, expired/revoked session, revoked grant, closed/inactive user, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - Customer, restaurant, driver, unverified MFA platform session, `operations`-only, `support`-only, `finance`-only, or native `Bearer` session: **`403 {"error": "forbidden"}`**.
  - Non-GET methods (`POST`, `PUT`, `PATCH`, `DELETE`): **`405`**.
  - All responses carry **`Cache-Control: private, no-store`**.
- **Privacy & Redaction:**
  - Returns IDs only (`operator_id`, `target_user_id`, `target_session_id`, `restaurant_id`); never joins or exposes user emails, phone numbers, names, password hashes, session tokens, or digests.
  - Read-time defense-in-depth scrubbing: `before`/`after` entries are allowlisted to `audit._PUBLIC_KEYS` and redacted `PROFILE_FIELDS` (any `PROFILE_FIELDS` value is emitted as `"[redacted]"` or `""`; unknown keys such as `email`, `phone`, `password`, `token`, `secret` are stripped); string values and `reason` pass through `audit._PRIVATE_TEXT` redaction.
  - Rejects arbitrary/private search query parameters (`email`, `phone`, `token`, `grant_id`, `q`, `search`, `reason`, etc.) with `400 {"error": "invalid_query"}`.
- **Flutter/native compatibility:** Existing `/auth/session`, customer, restaurant, driver, and native APIs are untouched. `GET /api/v1/staff/audit` is browser-only (`webSession`).

## Reads, Filters, and Bounded Pagination

| Operation | Endpoint | Auth / Checks | Query Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| Audit list | `GET /api/v1/staff/audit` | `console_denial("admin")` | `action` (`^[a-z0-9_]{1,32}$`), `outcome` (`"" \| success \| failed`), `status` (`100..599`), `operator_id` (`1..2^63-1`), `target_user_id` (`1..2^63-1`), `target_session_id` (`1..2^63-1`), `restaurant_id` (UUID), `date_from` (`YYYY-MM-DD`, UTC), `date_to` (`YYYY-MM-DD`, UTC), `page` (`1..10000`, default `1`), `page_size` (`1..50`, default `30`); rejects unknown or duplicate params | `{ items, page, page_size, total_count, total_pages, has_next, has_previous, filters, actions }` ordered deterministically by `(-created_at, -id)`. Each item includes `{ id, action, status, outcome, created_at, operator_id, restaurant_id, target_user_id, target_session_id, before, after, reason }` where `before`/`after` are sorted `{ key, value }` arrays | `400` (`invalid_query`, `invalid_action`, `invalid_outcome`, `invalid_status`, `invalid_operator_id`, `invalid_target_user_id`, `invalid_target_session_id`, `invalid_restaurant_id`, `invalid_date`, `invalid_date_range`, `invalid_page`, `invalid_page_size`), `401`, `403`, `405` |

## Actions (None — Read-Only Surface)

- Audit history is immutable and strictly read-only (`GET /staff/audit` only). No writes exist, and no requests are redirected or replayed for non-GET methods.

## Incoming Links and Safe Deep-Link Preservation

- `/admin` overview card and sidebar link (`audit` section in `backend/apps/accounts/overview.py`) already map to group `platform_admin`, `href: "/admin/audit"`, `legacy_href: "/api/v1/staff/console/audit"`.
- `/admin/audit` preserves only safe filter parameters (`action`, `outcome`, `status`, `operator_id`, `target_user_id`, `target_session_id`, `restaurant_id`, `date_from`, `date_to`, `page`, `page_size`) across deep links, reload, pagination, and `401` sign-in `returnTo`.
- Cross-links from target restaurant IDs to `/admin/restaurants/<uuid>` keep safe context; return navigation uses browser history / explicit back link preserving safe filter query parameters.

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console/audit` renders legacy HTML (`200 text/html`), `/admin` links to `/api/v1/staff/console/audit`, and `/admin/audit` works directly when authorized.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=platform_admin`): `/api/v1/staff/console/audit` issues safe `302` (`Cache-Control: private, no-store`, `Vary: Accept, Cookie`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`) to `/admin/audit` (preserving safe `page` only); `?format=json` and non-GET requests are never redirected.
- Revert by removing `platform_admin` from `DASHBOARD_ROLLOUT_GROUPS` (no DB rollback required).

## Acceptance Tests

- OpenAPI + Django PostgreSQL contract suite: `backend/apps/accounts/tests/test_audit_contract.py` (auth/MFA/role/native/revoked/X-Identity-ID/405 checks, `private, no-store`, schema validation against `docs/backend/openapi.yaml`, deterministic pagination >30 rows, filters for `action`/`outcome`/`status`/actor/targets/date range, empty match, invalid/duplicate/private query rejection, read-time redaction of private fields/text, HTML substitution rejection).
- Legacy HTML regression suite (existing): `backend/apps/accounts/tests/test_platform.py`, `backend/apps/accounts/tests/test_rollout.py`.
- Playwright end-to-end suite: `e2e/identity-audit.spec.ts` (uses fixture `seed-audit-history` for deterministic >30 events with success + failed statuses, redacted diffs, and target restaurant/user/session IDs, plus accounts `audit-admin@example.test`, `audit-ar@example.test`, `audit-ops@example.test`). Covers filtering, stable pagination, reload, deep link, return navigation, empty/invalid/retry states, stale-response cancellation, restricted operations-only denial, bounded single fetch per view, keyboard focus, AR/EN + light/dark + 390/768/1440 zero horizontal overflow and internal table scrolling.
- Visual regression snapshots: see visual baselines after wiring proxy/URLs/fixtures/generated types.
