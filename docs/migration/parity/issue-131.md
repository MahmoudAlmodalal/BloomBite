# Migration Parity Checklist — Ticket #131 (Create Private Restaurants & Save Profile Drafts)

Parent epic: **#121**
Rollout group: **`onboarding`** (`DASHBOARD_ROLLOUT_GROUPS=onboarding`, default **`off`**)
Legacy HTML retained until cutover **#163** (review/owner/publication mutations remain in legacy console until **#132–#134**).

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Deferral |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_queue.html` (`create` form) | Create a private restaurant listing by permanent slug (`action=create`, `slug`, `grant_id`, CSRF) | **Create form:** `/admin/restaurants/drafts` (`src/app/(dashboard)/admin/restaurants/drafts/`). Queue read/filter/paginate migrated in `#128` (`/admin/restaurants`). |
| `backend/apps/accounts/templates/accounts/console_detail.html` (`save` form & setup/services summary) | Edit bilingual profile (`name_en`, `name_ar`, `description_en`, `description_ar`), contact info (`email`, `phone`), preserve valid inputs on field errors, show review state/warnings/revision/services links (`delivery`, `drivers`) | **Resume & edit draft:** `/admin/restaurants/drafts?restaurant_id=<uuid>` (`src/app/(dashboard)/admin/restaurants/drafts/`). Reuses `GET /api/v1/staff/restaurants/{restaurant_id}` (`#128`) for read/reload. |
| `backend/apps/accounts/templates/accounts/console_fields.html` | Shared hidden CSRF + `grant_id` + `restaurant_id` + `revision` form fragment | Replaced on draft JSON mutations by `X-CSRFToken` header + JSON body `{ grant_id, slug }` (create) or `{ grant_id, restaurant_id, revision, ...profileFields }` (save) via same-origin proxy. |
| `console_detail.html` (`submit`, `approve`, `return`, `publish`, `unpublish`, `suspend`, `restore`, `invite_owner`, `remove_owner`) | Review workflow, publication, suspension, and owner management | **Deferred to `#132–#134`.** Explicit legacy fallback links preserved (`/api/v1/staff/console?restaurant_id=<uuid>`). |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, `operations` capability (`grant.can_manage or grant.operations`), matching `grant_id` in request body, matching `X-Identity-ID` header (when provided), and valid Django CSRF token (`X-CSRFToken`).
- **Denied:**
  - Unauthenticated, expired/revoked session, revoked grant, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - Customer, restaurant, driver, unverified MFA platform session, `support`-only, `finance`-only, native `Bearer` session, or mismatched/missing `grant_id`: **`403 {"error": "forbidden"}`**.
  - Missing or invalid CSRF token on browser cookie `POST`: Django CSRF **`403`**.
  - Unsupported HTTP methods (`GET`, `PUT`, `PATCH`, `DELETE`): **`405 {"error": "method_not_allowed"}`**.
  - All responses carry **`Cache-Control: private, no-store`** and **`X-Content-Type-Options: nosniff`**.
- **Flutter/native compatibility:** Existing `/auth/session`, customer, restaurant, driver, and native APIs remain untouched; native `Bearer` sessions are rejected on these browser-only staff endpoints.

## Reads, Actions, Filters, Inputs, and Outputs

| Operation | Endpoint | Auth / Checks | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| Resume/read draft | `GET /api/v1/staff/restaurants/{restaurant_id}` (`#128`) | `console_denial("operations")` | Path `restaurant_id` (UUID); no query params | `StaffRestaurantDetail` (profile fields, state, revision, warnings, owners, `service_links`) | `400` (`invalid_query`), `401`, `403`, `404` (`not_found`), `405` |
| Create private draft | `POST /api/v1/staff/restaurants/drafts` | `console_denial("operations")` + CSRF + `require_scope("operations")` + `onboarding.run_action("create")` | JSON `{ grant_id, slug }`; rejects query params and unexpected body keys | **`201`** `StaffRestaurantDetail` (`state: "draft"`, `published: false`, `suspended: false`, `revision: 1`, warnings include `unpublished`, `no_owner`, `incomplete_profile`) | `400` (`invalid`, `invalid_slug`), `401`, `403`, `405`, `409` (`slug_taken`, `retry`) |
| Save profile draft | `POST /api/v1/staff/restaurants/drafts/save` | `console_denial("operations")` + CSRF + `require_scope("operations")` + `onboarding.run_action("save", restaurant)` | JSON `{ grant_id, restaurant_id, revision, name_en?, name_ar?, description_en?, description_ar?, email?, phone? }` (at least one profile field); rejects query params and unexpected body keys | **`200`** `StaffRestaurantDetail` (updated revision, bilingual profile, warnings, `service_links`); if prior state was `approved`, resets application state to `draft` while published listing stays unchanged | `400` (`invalid`, `invalid_profile`, `invalid_email`, `invalid_phone`), `401`, `403`, `404` (`not_found`), `405`, `409` (`stale_revision`, `invalid_transition`, `retry`) |

### Privacy, Redaction, and Field Errors

- Newly created and draft-saved restaurants remain **private** (`Restaurant.is_visible=False`) and do not appear in customer discovery (`GET /api/v1/restaurants`, `GET /api/v1/discovery/search`) or direct customer links (`GET /api/v1/restaurants/{slug}` -> `404`).
- Audit records reuse `apps.accounts.audit.record`, which redacts email, phone, and changed profile values before writing `OperatorEvent`.
- `400` / `409` draft mutation responses return `{ error, message, field_errors? }` localized via `request.identity.language` (`en` / `ar`). All validation and transition decisions stay exclusively in Django.
- The UI preserves all valid entries on field errors, duplicate slug conflicts, stale revision conflicts, and uncertain write outcomes.

## Incoming Links, Safe GET Context, and Non-Replay Guarantee

- Primary route: `/admin/restaurants/drafts` (create mode) and `/admin/restaurants/drafts?restaurant_id=<uuid>` (edit mode).
- Safe GET context preserved across links: optional `state`, `page`, and `page_size` are preserved for the "Back to queue" link (`/admin/restaurants?state=...&page=...&page_size=...`) and excluded from POST payloads.
- Unauthenticated `401` redirects go to `/sign-in?returnTo=<sanitized_path>` via `dashboardPathFromLocation` (drops sensitive params like `token`, `email`, `phone`, `grant_id`).
- `maybe_redirect_console` redirects **only** `GET`/`HEAD` HTML navigations when `onboarding` is enabled and **never** redirects or replays `POST`/`PUT`/`PATCH`/`DELETE` or JSON/CSV requests.
- Uncertain writes (network error / timeout / `5xx` on `create` or `save`) are **never** auto-retried or replayed:
  - Uncertain `create`: prompts operator to check draft status via `GET /api/v1/staff/restaurants?state=draft&page=1&page_size=50` (navigates to edit view if found) before allowing manual retry.
  - Uncertain `save`: prompts operator to check the latest saved version via `GET /api/v1/staff/restaurants/{restaurant_id}`, compares revision/fields, and requires explicit user action before retrying.
- Duplicate submit prevention: synchronous `inFlightRef` guard + disabled `<fieldset>` + loading submit button prevent concurrent duplicate POSTs.

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console` renders legacy HTML (`200 text/html`) with create/save forms; `/admin/restaurants/drafts` remains directly accessible to authorized operations staff.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=onboarding`): legacy HTML `GET` redirects safely to `/admin/restaurants` or `/admin/restaurants/<uuid>`, while `POST /api/v1/staff/console` continues serving legacy writes without redirecting or replaying.
- Revert by removing `onboarding` from `DASHBOARD_ROLLOUT_GROUPS` (no DB rollback required).
- Navigation: queue create button -> `/admin/restaurants/drafts`; queue/detail edit link -> `/admin/restaurants/drafts?restaurant_id=<uuid>` (preserving safe `state`, `page`, `page_size`).

## Acceptance Tests

- OpenAPI + Django PostgreSQL contract suite: `backend/apps/accounts/tests/test_drafts_contract.py` (uses `docs/backend/openapi.yaml`, validates `201`/`200`/`400`/`401`/`403`/`404`/`405`/`409` schemas, `private, no-store`, CSRF checks, MFA/scope/native rejection, duplicate slug, stale revision, concurrent save race, customer discovery 404 isolation, audit PII redaction, AR/EN messages, HTML substitution rejection).
- Playwright end-to-end suite: `e2e/identity-drafts.spec.ts` (create private draft, verify reload survival and customer discovery/direct link 404, edit profile with invalid field preserving valid entries, duplicate slug, double-click submit guard, stale update conflict without losing edits, uncertain write recheck flow, locked `submitted` draft read-only view, restricted `support`-only denied, AR/EN + light/dark + 390/768/1440 zero horizontal overflow, keyboard focus, bounded requests without duplicate fetches).
