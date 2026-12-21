# Migration Parity Checklist — Ticket #134 (Publish, Unpublish, Suspend, and Restore Restaurants)

Parent epic: **#121**
Rollout group: **`onboarding`** (`DASHBOARD_ROLLOUT_GROUPS=onboarding`, default **`off`**)
Legacy HTML retained until cutover **#163**.

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Reuse |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_detail.html` (`Publication and suspension` panel) | Forms for `publish` (no reason), `unpublish` (required reason), `suspend` (required reason), and `restore` (required reason), guarded by `grant_id`, `restaurant_id`, `revision`, and CSRF token; displays publication/suspension badges and status/error alerts | `src/components/dashboard/visibility-actions.tsx` (`VisibilityActions`) mounted inside `src/components/dashboard/restaurant-detail.tsx` (`/admin/restaurants/[id]`), reusing shared `ConfirmDialog`, `FormField`, `NoticeBanner`, `ConflictBanner`, and `Button` |
| `backend/apps/accounts/console.py` (`restaurant_console`) | Browser-only platform ops gate (`console_denial("operations")`), UUID lookup, delegates `POST` to `onboarding.run_action`, renders localized `ERRORS` | `POST /api/v1/staff/restaurants/visibility` (`backend/apps/accounts/visibility_api.py`) **reusing `console_denial`, `onboarding.run_action`, `console.ERRORS`, and `drafts_api._detail_payload`** |
| `backend/apps/catalog/services/onboarding.py` (`change_profile`, `ordering_eligible`) | Row-locked (`select_for_update`) optimistic revision check, transition rules, reason validation, and publication/suspension state changes | Unchanged; invoked transitively via `onboarding.run_action` |
| `backend/apps/accounts/audit.py` (`record`) | Records `OperatorEvent` with `state`, `revision`, `published`, `suspended`, `pending_publication`, and redacted `reason` | Unchanged; invoked transitively via `onboarding.run_action` |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, and `operations` capability (`can_manage=True` or `operations=True`) via `console_denial(request, "operations")` and `core.require_scope(request, "operations")`.
- **Denied:**
  - Unauthenticated, expired/revoked session, revoked grant, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - Customer, restaurant, driver, unverified MFA platform session, `support`-only, `finance`-only, or native `Bearer` session: **`403 {"error": "forbidden"}`**.
  - Missing or mismatched `grant_id` in request body: **`403 {"error": "forbidden"}`**.
  - Missing or invalid CSRF token on browser `POST`: **`403`** (enforced by Django `csrf_protect`).
  - Unsupported methods (`GET`, `PUT`, `PATCH`, `DELETE`): **`405 {"error": "method_not_allowed"}`**.
  - All responses carry **`Cache-Control: private, no-store`** and **`X-Content-Type-Options: nosniff`**.
- **Flutter/native compatibility:** Existing `/auth/session`, `/auth/native-login`, `/restaurants`, `/restaurants/{slug}`, and `/discovery/search` contracts are unchanged. Native `Bearer` requests to `/api/v1/staff/restaurants/visibility` are rejected with `403`.

## Reads, Actions, Filters, and Outputs

| Operation | Endpoint | Auth / CSRF | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| Detail read (existing) | `GET /api/v1/staff/restaurants/{restaurant_id}` | `console_denial("operations")` | Path: UUID `restaurant_id` | `StaffRestaurantDetail` (`revision`, `state`, `published`, `suspended`, `pending_publication`, `warnings`, etc.) | `400`, `401`, `403`, `404`, `405` |
| Publish | `POST /api/v1/staff/restaurants/visibility` | `console_denial("operations")` + `require_scope("operations")` + `X-CSRFToken` + `X-Identity-ID` | JSON: `{ grant_id, restaurant_id, revision, action: "publish" }` (no `reason` accepted) | `200 StaffRestaurantDetail`; copies `PUBLIC_FIELDS` from application, sets `published=true`, `pending_publication=false`, increments `revision`, writes `OperatorEvent(action="publish")` | `400` (`invalid`), `401`, `403`, `404` (`not_found`), `405`, `409` (`invalid_transition`, `stale_revision`, `retry`) |
| Unpublish | `POST /api/v1/staff/restaurants/visibility` | Same as above | JSON: `{ grant_id, restaurant_id, revision, action: "unpublish", reason }` (`1..500` trimmed) | `200 StaffRestaurantDetail`; sets `published=false`, `pending_publication=(state == "approved")`, increments `revision`, writes `OperatorEvent(action="unpublish")` | `400` (`invalid`, `reason_required`, `invalid_reason`), `401`, `403`, `404`, `405`, `409` (`invalid_transition`, `stale_revision`, `retry`) |
| Suspend | `POST /api/v1/staff/restaurants/visibility` | Same as above | JSON: `{ grant_id, restaurant_id, revision, action: "suspend", reason }` (`1..500` trimmed) | `200 StaffRestaurantDetail`; sets `suspended=true` (preserves `published`), increments `revision`, writes `OperatorEvent(action="suspend")` | Same as `unpublish` |
| Restore | `POST /api/v1/staff/restaurants/visibility` | Same as above | JSON: `{ grant_id, restaurant_id, revision, action: "restore", reason }` (`1..500` trimmed) | `200 StaffRestaurantDetail`; sets `suspended=false` (prior `published` determines customer visibility), increments `revision`, writes `OperatorEvent(action="restore")` | Same as `unpublish` |

## Transition Rules and Customer Policy Verification

- **Customer discovery (`GET /api/v1/restaurants`, `GET /api/v1/discovery/search`), direct links (`GET /api/v1/restaurants/{slug}`), and `ordering_eligible(restaurant)`** all enforce `visible_restaurants()` (`is_visible=True` AND `suspended=False`).
- `publish`: permitted only when `state == "approved"`, `pending_publication=True`, and `suspended=False`. Makes listing visible in discovery, direct links, and `ordering_eligible=True`.
- `unpublish`: permitted only when `published=True`. Immediately hides from discovery, returns `404` on direct link, sets `ordering_eligible=False`, and marks `pending_publication=True` if `state == "approved"`.
- `suspend`: permitted only when `suspended=False`. Immediately hides from discovery, returns `404` on direct link, sets `ordering_eligible=False`, and preserves prior `published` flag.
- `restore`: permitted only when `suspended=True`. Clears `suspended`; returns listing to customer visibility only if `published=True` (remains private if unpublished before or during suspension).
- Query parameters on `POST` and actions outside `publish|unpublish|suspend|restore` (e.g. `approve`, `save`, `create`) are rejected with `400 {"error": "invalid"}`.

## Confirmations, Conflicts, and Never-Replay Rules

- Every visibility action requires explicit confirmation in `ConfirmDialog` stating customer-discovery, direct-link, and ordering consequences before sending `POST`.
- Destructive transitions (`unpublish`, `suspend`) use `variant="destructive"` and `role="alertdialog"`; `publish` and `restore` use `variant="primary"` and `role="dialog"`.
- CSRF token (`GET /api/v1/auth/csrf`) is fetched only on confirmed submit (zero prefetch on render).
- Stale `revision` (`409 stale_revision`), `409 retry`, and `409 invalid_transition` render `ConflictBanner` and require explicit refresh (`onRefresh`) before retrying.
- Network errors and `5xx` responses are treated as uncertain writes: UI never auto-retries and instructs the operator to refresh/recheck current visibility before retrying.
- Legacy `POST /api/v1/staff/console` is **never redirected or replayed** during rollout.

## Incoming Links, Safe GET Context, and Rollout Fallback

- Mounted directly inside `/admin/restaurants/[id]`; safe GET context (`state`, `page`, `page_size`) is preserved on `/admin/restaurants/[id]` and `/sign-in?returnTo=...` redirects.
- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console?restaurant_id=<uuid>` renders legacy `console_detail.html` (`200 text/html`), while `/admin/restaurants/[id]` can also be used directly.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=onboarding`): legacy `GET` redirects safely to `/admin/restaurants/<uuid>` (`allowed_params=()`). Legacy `POST` continues executing without redirect or replay.
- Revert by removing `onboarding` from `DASHBOARD_ROLLOUT_GROUPS` (shared PostgreSQL tables and `OperatorEvent` audit log; no schema rollback required).

## Acceptance Tests

- Django + PostgreSQL + OpenAPI contract suite: `backend/apps/accounts/tests/test_visibility_contract.py`.
- Playwright E2E suite: `e2e/identity-visibility.spec.ts`.
