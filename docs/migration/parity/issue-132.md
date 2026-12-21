# Migration Parity Checklist — Ticket #132 (Invite and Remove Restaurant Owners)

Parent epic: **#121**
Rollout group: **`onboarding`** (`DASHBOARD_ROLLOUT_GROUPS=onboarding`, default **`off`**)
Legacy HTML retained until cutover **#163** (review/publication/suspension mutations remain in legacy console until **#133–#134**).

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Deferral |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_detail.html` (`Ownership` panel: `invite_owner` form) | Invite an active owner by email (`action=invite_owner`, `email`, `grant_id`, `restaurant_id`, `revision`, CSRF) | **OwnerActions component:** `src/components/dashboard/owners-actions.tsx` embedded in `/admin/restaurants/[id]` (`src/components/dashboard/restaurant-detail.tsx`). |
| `backend/apps/accounts/templates/accounts/console_detail.html` (`Ownership` panel: `remove_owner` button per owner when `owners\|length > 1`) | Remove an existing active owner with optimistic grant revision check (`action=remove_owner`, `member_id`, `member_revision`, `grant_id`, `restaurant_id`, `revision`, CSRF) | **OwnerActions component:** destructive remove button hidden when only 1 active owner remains (with explanatory hint) + `ConfirmDialog` (`role="alertdialog"`) before `POST /api/v1/staff/restaurants/owners`. Django still enforces `last_owner` (`409`) on concurrent/direct requests. |
| `backend/apps/accounts/templates/accounts/console_fields.html` | Shared hidden CSRF + `grant_id` + `restaurant_id` + `revision` form fragment | Replaced on JSON mutations by `X-CSRFToken` header (from `GET /api/v1/auth/csrf`) + `X-Identity-ID` header + strict JSON body via same-origin proxy (`/api/v1/staff/restaurants/owners`). |
| `POST /api/v1/auth/invite/register` & `POST /api/v1/auth/invite/accept` | Existing invitation registration/acceptance flow | **Reused unchanged.** Invitations issued from `/api/v1/staff/restaurants/owners` follow the exact existing token acceptance path to grant or upgrade workspace ownership. |
| `console_detail.html` (`submit`, `approve`, `return`, `publish`, `unpublish`, `suspend`, `restore`) | Review workflow, publication, and suspension | **Deferred to `#133–#134`.** Explicit legacy fallback links preserved (`/api/v1/staff/console?restaurant_id=<uuid>&legacy=1`). |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, `operations` capability (`grant.can_manage or grant.operations`), matching `grant_id` in JSON body, matching `X-Identity-ID` header (when provided), and valid Django CSRF token (`X-CSRFToken`).
- **Denied:**
  - Unauthenticated, expired/revoked session, revoked grant, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - Customer, restaurant, driver, unverified MFA platform session, `support`-only, `finance`-only, native `Bearer` session, or missing/mismatched `grant_id`: **`403 {"error": "forbidden"}`**.
  - Removing a non-existent, inactive, non-owner, or cross-restaurant `member_id`: **`403 {"error": "forbidden"}`**.
  - Missing or invalid CSRF token on browser cookie `POST`: Django CSRF **`403`**.
  - Unsupported HTTP methods (`GET`, `PUT`, `PATCH`, `DELETE`): **`405 {"error": "method_not_allowed"}`**.
  - All responses carry **`Cache-Control: private, no-store`** and **`X-Content-Type-Options: nosniff`**.
- **Flutter/native compatibility:** Existing `/auth/session`, customer, restaurant, driver, and native APIs remain untouched; native `Bearer` sessions are rejected on this browser-only staff endpoint.

## Reads, Actions, Filters, Inputs, and Outputs

| Operation | Endpoint | Auth / Checks | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| Read owners & detail | `GET /api/v1/staff/restaurants/{restaurant_id}` (`#128`) | `console_denial("operations")` | Path `restaurant_id` (UUID); no query params | `StaffRestaurantDetail` (including `owners[]` with `id`, `revision`, `email` and `warnings[]`) | `400` (`invalid_query`), `401`, `403`, `404` (`not_found`), `405` |
| Invite owner | `POST /api/v1/staff/restaurants/owners` | `console_denial("operations")` + CSRF + `require_scope("operations")` + `onboarding.run_action("invite_owner", restaurant)` | JSON `{ grant_id, restaurant_id, action: "invite_owner", email }`; rejects query params, non-JSON, and unexpected keys | **`200`** `StaffRestaurantDetail` (with `has_owner` warnings recalculated); sends 24h invitation email; revokes prior pending invite from same inviter for same email/restaurant | `400` (`invalid`, `invalid_email`), `401`, `403`, `404` (`not_found`), `405`, `409` (`already_member`, `retry`), `503` (`delivery_failed`) |
| Remove owner | `POST /api/v1/staff/restaurants/owners` | `console_denial("operations")` + CSRF + `require_scope("operations")` + `onboarding.run_action("remove_owner", restaurant)` | JSON `{ grant_id, restaurant_id, action: "remove_owner", member_id, member_revision }`; rejects query params, non-JSON, and unexpected keys | **`200`** `StaffRestaurantDetail` (removed owner absent, `warnings[]` recalculated); revokes removed grant's active sessions and pending invitations issued by or sent to that member for this restaurant; keeps unrelated grants and audit history intact | `400` (`invalid`), `401`, `403` (`forbidden` for wrong scope/member/role), `404` (`not_found`), `405`, `409` (`stale_revision`, `last_owner`, `retry`) |

### Duplicate, Upgrade, Removal, and Audit Rules

- Inviting an existing **active owner** of the same restaurant fails with **`409 {"error": "already_member", "message": ...}`**.
- Inviting an existing **kitchen** or **manager** member of the same restaurant is **allowed**; accepting upgrades their existing grant in-place to `owner` and forces re-authentication (`{"reauthenticate": true}`).
- Inviting an existing user with unrelated grants (customer or another restaurant) is **allowed**; accepting creates the new owner grant without touching unrelated grants.
- Removing the **last active owner** fails with **`409 {"error": "last_owner", "message": ...}`** (including under concurrent `REPEATABLE READ` removal attempts via `serialize_membership`).
- Removing with a stale `member_revision` fails with **`409 {"error": "stale_revision", "message": ...}`**.
- Removal immediately revokes `LoginSession` rows for that grant (`revoked_at=now`) so refresh and direct `/api/v1/workspace` requests return **`401`**, while unrelated grants and `OperatorEvent` audit history stay intact.
- Audit records reuse `apps.accounts.audit.record` (`invite_member`, `remove_member`) with allowlisted `_PUBLIC_KEYS` so email addresses and tokens are never stored in `OperatorEvent`.
- All `400`/`409`/`503` mutation errors include localized `message` (EN/AR via `request.identity.language`) and optional `field_errors` (e.g. `email`). `401`/`403`/`404`/`405` keep the exact `{ error }` contract.

## Incoming Links, Safe GET Context, and Non-Replay Guarantee

- Primary destination: `/admin/restaurants/[id]` (preserving safe GET params `state`, `page`, `page_size` on the back link).
- `OwnerActions` receives `{ detail, onRefresh }` from `RestaurantDetail` and performs **no** duplicate fetch on mount.
- Unauthenticated `401` redirects go to `/sign-in?returnTo=<sanitized_path>` via `dashboardPathFromLocation` (dropping sensitive params such as `token`, `email`, `phone`, `grant_id`).
- `maybe_redirect_console` redirects **only** `GET`/`HEAD` HTML navigations when `onboarding` is enabled and **never** redirects or replays `POST` writes.
- Uncertain writes (network error, timeout, or non-`delivery_failed` `5xx`) are **never** auto-retried or replayed; the UI preserves input and prompts the operator to check the latest owner list via `onRefresh()` before retrying.
- Synchronous `inFlightRef` guard + disabled form fieldset / busy dialog buttons prevent concurrent duplicate submissions.

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console?restaurant_id=<uuid>` renders legacy HTML (`200 text/html`) with the `Ownership` panel.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=onboarding`): legacy HTML `GET` redirects to `/admin/restaurants/<uuid>`, while `POST /api/v1/staff/console` continues handling legacy owner writes without redirecting or replaying.
- Revert by removing `onboarding` from `DASHBOARD_ROLLOUT_GROUPS` (no DB rollback required).

## Acceptance Tests

- OpenAPI + Django PostgreSQL contract suite: `backend/apps/accounts/tests/test_owners_contract.py` (validates against `SPEC` from `apps.catalog.tests.api.helpers`; covers auth, MFA, native rejection, scope, CSRF, method, `invite_owner` success + acceptance + kitchen upgrade + duplicate `409` + invalid email `400` + `delivery_failed` `503` + audit redaction, `remove_owner` success + session revocation + unrelated grant preservation + audit preservation + stale revision `409` + `last_owner` `409` + cross-restaurant `403` + concurrent removal race + AR/EN messages + `private, no-store` headers).
- Playwright end-to-end suite: `e2e/identity-owners.spec.ts` (full invite -> mailbox -> accept -> workspace access -> duplicate -> confirm remove -> reload + revoked direct workspace request + stale revision + uncertain write recheck + keyboard dialog focus/Escape + restricted `support`-only denied + EN light and AR dark across 390/768/1440 with zero horizontal overflow and bounded requests without duplicate fetches).
