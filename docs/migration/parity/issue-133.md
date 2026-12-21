# Migration Parity Checklist — Ticket #133 (Submit, Return and Approve Restaurant Applications)

Parent epic: **#121**
Rollout group: **`onboarding`** (`DASHBOARD_ROLLOUT_GROUPS=onboarding`, default **`off`**)
Legacy HTML retained until cutover **#163** (publication/suspension mutations remain in `#134`).

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Deferral |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_detail.html` (`action=submit` form when `draft`/`returned`) | Staff submits a saved complete profile draft (`action=submit`, `grant_id`, `restaurant_id`, `revision`, CSRF) | **ReviewActions component:** `src/components/dashboard/review-actions.tsx` embedded in `/admin/restaurants/[id]` (`src/components/dashboard/restaurant-detail.tsx`) via `POST /api/v1/staff/restaurants/review`. |
| `backend/apps/accounts/templates/accounts/console_detail.html` (`action=return` form when `submitted`) | Reviewer returns an application with a required reason (`action=return`, `reason`, `grant_id`, `restaurant_id`, `revision`, CSRF) | **ReviewActions component:** required reason field (`dir="auto"`, `maxLength=500`) + `ConfirmDialog` (`role="alertdialog"`) before `POST /api/v1/staff/restaurants/review`. |
| `backend/apps/accounts/templates/accounts/console_detail.html` (`action=approve` form when `submitted`) | Reviewer approves an application with a required reason (`action=approve`, `reason`, `grant_id`, `restaurant_id`, `revision`, CSRF) | **ReviewActions component:** required reason field (`dir="auto"`, `maxLength=500`) + `ConfirmDialog` (`role="dialog"`) before `POST /api/v1/staff/restaurants/review`. Approval sets `pending_publication=true` and leaves `published` unchanged (separate `#134` publication controls). |
| `backend/apps/accounts/templates/accounts/console_fields.html` | Shared hidden CSRF + `grant_id` + `restaurant_id` + `revision` form fragment | Replaced on JSON mutations by `X-CSRFToken` header (from `GET /api/v1/auth/csrf`) + `X-Identity-ID` header + strict JSON body via same-origin proxy (`/api/v1/staff/restaurants/review`). |
| `POST /api/v1/workspace/submit` & `POST /api/v1/workspace/profile` | Owner saves draft changes and submits/resubmits applications | **Reused unchanged.** Existing owner workspace (`src/components/identity/restaurant.tsx`) handles owner draft edits, submission, viewing latest review feedback (`reason`), correction, and resubmission. |
| `console_detail.html` (`publish`, `unpublish`, `suspend`, `restore`) | Publication and suspension controls | **Separate controls (`#134`).** Approval never publishes a listing directly. |

## Roles, Workspaces, and Access Control

- **Allowed (reviewer / staff review endpoint):** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, `operations` capability (`grant.can_manage or grant.operations`), matching `grant_id` in JSON body, matching `X-Identity-ID` header (when provided), and valid Django CSRF token (`X-CSRFToken`).
- **Allowed (owner submit flow):** Existing `POST /api/v1/workspace/submit` requires active `restaurant` grant with `member_role="owner"`.
- **Denied on `POST /api/v1/staff/restaurants/review`:**
  - Unauthenticated, expired/revoked session, revoked grant, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - Customer, restaurant, driver, unverified MFA platform session, `support`-only, `finance`-only, native `Bearer` session, or missing/mismatched `grant_id`: **`403 {"error": "forbidden"}`**.
  - Missing or invalid CSRF token on browser cookie `POST`: Django CSRF **`403`**.
  - Unsupported HTTP methods (`GET`, `PUT`, `PATCH`, `DELETE`): **`405 {"error": "method_not_allowed"}`**.
  - All responses carry **`Cache-Control: private, no-store`** and **`X-Content-Type-Options: nosniff`**.
- **Flutter/native compatibility:** Existing `/auth/session`, customer discovery, restaurant workspace, driver, and native APIs remain untouched; native `Bearer` sessions are rejected on this browser-only staff endpoint.

## Reads, Actions, Filters, Inputs, and Outputs

| Operation | Endpoint | Auth / Checks | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| Read queue & detail | `GET /api/v1/staff/restaurants` & `GET /api/v1/staff/restaurants/{restaurant_id}` (`#128`) | `console_denial("operations")` | Optional `state`, `page`, `page_size` on queue; UUID `restaurant_id` on detail | `StaffRestaurantQueue` / `StaffRestaurantDetail` (includes `state`, `state_label`, `reason`, `revision`, `published`, `suspended`, `pending_publication`, `warnings`) | `400` (`invalid_query`), `401`, `403`, `404` (`not_found`), `405` |
| Owner submit / resubmit | `POST /api/v1/workspace/submit` (existing) | `require_scope("owner")` | `{ grant_id, revision }` | `profile_data` with `state="submitted"`, `reason=""` | `400` (`incomplete_profile`, `invalid`), `401`, `403`, `409` (`invalid_transition`, `stale_revision`) |
| Staff submit / return / approve | `POST /api/v1/staff/restaurants/review` | `console_denial("operations")` + CSRF + `require_scope("operations")` + `onboarding.run_action(action, restaurant)` | JSON `{ grant_id, restaurant_id, revision, action: "submit" }` or `{ grant_id, restaurant_id, revision, action: "return" \| "approve", reason }`; rejects query params, disallowed actions, and unexpected keys | **`200`** `StaffRestaurantDetail` (from `drafts_api._detail_payload`); `approve` sets `pending_publication=true` and leaves `published` unchanged | `400` (`invalid`, `invalid_profile`, `incomplete_profile`, `reason_required`, `invalid_reason`), `401`, `403`, `404` (`not_found`), `405`, `409` (`invalid_transition`, `stale_revision`, `retry`) |

### Transition, Concurrency, Publication, and Audit Rules

- **Valid transitions:**
  - `draft` / `returned` -> `submit` -> `submitted` (requires complete AR/EN name/description, valid email, valid phone; clears `reason`, `reviewer_id`, `reviewed_at`).
  - `submitted` -> `return` (with required `reason`, 1–500 trimmed chars) -> `returned` (`pending_publication=false`).
  - `submitted` -> `approve` (with required `reason`, 1–500 trimmed chars) -> `approved` (`pending_publication=true`).
- **Invalid transitions** (e.g., `draft` -> `approve`/`return`, `submitted` -> `submit`, `returned` -> `approve`/`return`, `approved` -> `submit`/`return`/`approve`): **`409 {"error": "invalid_transition", "message": ...}`**.
- **Concurrent decisions / stale revision:** `change_profile` acquires `Restaurant.objects.select_for_update()` and compares `revision`; losing concurrent writers receive **`409 {"error": "stale_revision", "message": ...}`** with zero DB/audit mutations.
- **Separate publication controls:** `approve` never sets `Restaurant.is_visible = True`; unpublished restaurants remain hidden (`404` on direct link, absent from list/discovery search, `ordering_eligible() == False`) until explicitly published via visibility controls.
- **Audit logging:** Reuses `apps.accounts.audit.record` via `onboarding.run_action` (`submit`, `return`, `approve`); private values in `reason` (emails, phones, long tokens) are redacted via `_PRIVATE_TEXT`.
- **Localization:** All `400`/`409` responses include localized `message` (EN/AR via `request.identity.language`). `401`/`403`/`404`/`405` keep the exact `{ error }` contract.

## Incoming Links, Safe GET Context, and Non-Replay Guarantee

- Primary destination: `/admin/restaurants/[id]` (preserving safe GET params `state`, `page`, `page_size` on queue/detail back link).
- `ReviewActions` receives `{ detail, onRefresh }` from `RestaurantDetail` and performs **no** duplicate fetch on mount.
- Unauthenticated `401` redirects go to `/sign-in?returnTo=<sanitized_path>` via `dashboardPathFromLocation` (stripping sensitive query params such as `token`, `email`, `phone`, `grant_id`).
- `maybe_redirect_console` redirects **only** `GET`/`HEAD` HTML navigations when `onboarding` is enabled and **never** redirects or replays `POST` writes.
- Uncertain writes (network error, timeout, or `5xx`) are **never** auto-retried or replayed; the UI preserves typed reason drafts and prompts the operator to recheck status via `onRefresh()` before retrying.
- Synchronous `inFlightRef` guard + disabled triggers/dialog buttons prevent concurrent duplicate submissions.

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console?restaurant_id=<uuid>` renders legacy HTML (`200 text/html`) with `submit`, `return`, and `approve` forms.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=onboarding`): legacy HTML `GET` redirects to `/admin/restaurants/<uuid>`, while `POST /api/v1/staff/console` continues handling legacy writes without redirecting or replaying.
- Revert by removing `onboarding` from `DASHBOARD_ROLLOUT_GROUPS` (no DB rollback required).

## Acceptance Tests

- OpenAPI + Django PostgreSQL contract suite: `backend/apps/accounts/tests/test_review_contract.py` (validates against `SPEC` from `apps.catalog.tests.api.helpers`; covers auth, MFA, native rejection/Flutter compat, scope, CSRF, methods, query/key validation, full owner submit -> return -> correct -> resubmit -> approve flow, separate publication visibility checks, invalid transitions, stale revision, concurrent `return` vs `approve` race, PII audit redaction, AR/EN messages, and `private, no-store` headers).
- Playwright end-to-end suite: `e2e/identity-review-actions.spec.ts` (owner submit -> reviewer return with reason -> reload -> owner sees reason, corrects, resubmits -> reviewer approves -> reload -> queue status and reason verified, restaurant remains private until published, simulated 409 conflict & 503 uncertain write non-retry, keyboard focus/Escape on dialogs, restricted `support`-only denied, EN light & AR dark across 390/768/1440 with zero overflow and touch target >= 44px, bounded requests without duplicate fetches, and visual snapshot coverage).
