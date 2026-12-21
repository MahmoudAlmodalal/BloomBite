# Migration Parity Checklist — Ticket #135 (Manage Platform Staff Permissions and Access)

Parent epic: **#121**
Rollout group: **`platform_admin`** (`DASHBOARD_ROLLOUT_GROUPS=platform_admin`, default **`off`**)
Legacy HTML retained until cutover **#163**.

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Reuse |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform header, RTL/LTR/theme chrome, capability-gated navigation | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` |
| `backend/apps/accounts/templates/accounts/platform_admin.html` | List platform staff grants (`user__email`, `active`, `revision`, 10 permission flags), self indicator (`You`), permission checkboxes, reason input, `Save permissions`, `Suspend platform access`, `Restore platform access`, status/conflict/error banners | `/admin/staff` (`src/app/(dashboard)/admin/staff/page.tsx`, `src/app/(dashboard)/admin/staff/staff-manager.tsx`, `src/app/(dashboard)/admin/staff/staff-manager.module.css`) |
| `backend/apps/accounts/platform.py` (`administration`, `_update_staff`) | Admin access check, self-edit block, `select_for_update` optimistic revision check, permission update, suspend/restore, invitation revocation, `core.revoke_all`, `audit.record` | `GET`/`POST /api/v1/staff/team` (`backend/apps/accounts/staff_admin_api.py`) **reusing `platform._update_staff` directly without modifying `platform.py`** |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, and `can_manage=True` (`console_denial(request, "admin")`).
- **Denied:**
  - Unauthenticated, expired/revoked session, revoked grant, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - Customer, restaurant, driver, unverified MFA platform session, `operations`-only, `support`-only, `finance`-only, or native `Bearer` session: **`403 {"error": "forbidden"}`**.
  - Missing or mismatched `grant_id` on `POST`: **`403 {"error": "forbidden"}`**.
  - Missing or invalid CSRF token on browser `POST`: **`403`** (enforced by Django `csrf_protect`).
  - Self-modification or non-platform/inactive/closed target grant on `POST`: **`403 {"error": "forbidden"}`**.
  - All responses carry **`Cache-Control: private, no-store`**.
- **Flutter/native compatibility:** Existing `/auth/session`, `/auth/native-login`, customer, restaurant, driver, and native APIs are untouched. Native `Bearer` requests to `/api/v1/staff/team` are explicitly rejected with `403`.

## Reads, Actions, Filters, and Outputs

| Operation | Endpoint | Auth / CSRF | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| Staff list read | `GET /api/v1/staff/team` | `console_denial("admin")` | Query: `status` (`"" \| active \| suspended`), `page` (`1..10000`, default `1`), `page_size` (`1..50`, default `30`); rejects unknown or duplicate params | `{ current_grant_id, items: [{ id, email, active, revision, is_self, permissions }], page, page_size, total_count, total_pages, has_next, has_previous, status }` ordered by `user__email`, `id` | `400` (`invalid_query`, `invalid_status`, `invalid_page`, `invalid_page_size`), `401`, `403`, `405` |
| Update permissions | `POST /api/v1/staff/team` | `console_denial("admin")` + `require_scope("admin")` + `X-CSRFToken` + `X-Identity-ID` | JSON: `{ grant_id, target, revision, action: "permissions", reason, permissions: { can_manage, operations, support, finance, cashier, provider_reconcile, settlement_prepare, settlement_review, payout_record, payout_reconcile } }` | `{ item: StaffMember, action: "permissions" }`; increments `revision`, revokes pending inviter invitations for removed capabilities, calls `core.revoke_all(target.user)`, writes `OperatorEvent(action="platform_permissions")` | `400` (`invalid`, `invalid_action`, `invalid_target`, `invalid_revision`, `invalid_reason`, `invalid_permissions`, `invalid_change`), `401`, `403`, `405`, `409` (`conflict`, `retry`) |
| Suspend staff | `POST /api/v1/staff/team` | Same as above | JSON: `{ grant_id, target, revision, action: "suspend", reason }` | `{ item: StaffMember, action: "suspend" }`; sets `active=false`, increments `revision`, revokes pending inviter and target platform invitations, calls `core.revoke_all(target.user)`, writes `OperatorEvent(action="platform_suspend")` | Same as above |
| Restore staff | `POST /api/v1/staff/team` | Same as above | JSON: `{ grant_id, target, revision, action: "restore", reason }` | `{ item: StaffMember, action: "restore" }`; sets `active=true`, increments `revision`, calls `core.revoke_all(target.user)`, writes `OperatorEvent(action="platform_restore")` | Same as above |

## Permissions Vocabulary (Exact Parity with `platform._PERMISSIONS`)

`can_manage`, `operations`, `support`, `finance`, `cashier`, `provider_reconcile`, `settlement_prepare`, `settlement_review`, `payout_record`, `payout_reconcile`.

No password hashes, session tokens, TOTP secrets, phone numbers, or unrelated user fields are returned.

## Actions, Side Effects, and Never-Replay Rules

- Changing permissions on a suspended grant is rejected (`400 invalid_change`).
- No-op changes (identical permissions or suspending an already suspended grant) are rejected (`400 invalid_change`).
- Stale `revision` returns `409 conflict`; UI displays `ConflictBanner` and requires explicit refresh before retrying.
- Network/5xx uncertain writes never auto-retry; UI warns the operator to recheck current access (`GET /api/v1/staff/team`) before retrying.
- Legacy `POST /api/v1/staff/console/admin` is **never redirected or replayed** during rollout.
- Destructive suspend and restore actions require confirmation via `ConfirmDialog` in `/admin/staff`.

## Incoming Links and Safe GET Context

- `/admin` overview card and sidebar link (`staff` section in `backend/apps/accounts/overview.py`) resolve via `buildDashboardSectionHref` using rollout group `platform_admin`:
  - Off: `/api/v1/staff/console/admin`
  - On: `/admin/staff`
- Legacy `GET /api/v1/staff/console/admin` redirect (to be wired by coordinator in `backend/apps/accounts/platform.py` under `platform_admin`) should redirect only `GET`/`HEAD` HTML requests to `/admin/staff` with `allowed_params=()` (zero sensitive params forwarded).
- `/admin/staff` preserves only safe `status`, `page`, and `page_size` across deep links, reload, and `/sign-in?returnTo=...` redirects.
- `/admin/staff` provides links to legacy console (`/api/v1/staff/console/admin`) and audit history (resolved from `overview.sections` `audit` entry, falling back to `/api/v1/staff/console/audit`).

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console/admin` renders legacy HTML (`200 text/html`), `/admin` links to `/api/v1/staff/console/admin`, and `/admin/staff` works directly when authorized.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=platform_admin`): `/api/v1/staff/console/admin` issues safe `302` (`Cache-Control: private, no-store`, `Vary: Accept, Cookie`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`) to `/admin/staff`; `?format=json` and `POST` are never redirected.
- Revert by removing `platform_admin` from `DASHBOARD_ROLLOUT_GROUPS` (no DB rollback required; both interfaces share `Grant` and `OperatorEvent` via `platform._update_staff`).

## Acceptance Tests

- Django + PostgreSQL + OpenAPI contract suite: `backend/apps/accounts/tests/test_staff_admin_contract.py`.
- Playwright E2E suite: `e2e/identity-staff_admin.spec.ts`.
- Existing regression suite: `backend/apps/accounts/tests/test_platform.py`.
