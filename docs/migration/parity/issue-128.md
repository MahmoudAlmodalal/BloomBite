# Migration Parity Checklist — Ticket #128 (Restaurant Onboarding Queue & Read Detail)

Parent epic: **#121**  
Rollout group: **`onboarding`** (`DASHBOARD_ROLLOUT_GROUPS=onboarding`, default **`off`**)  
Legacy HTML retained until cutover **#163** (writes remain in legacy console until **#131–#134**).

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Deferral |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform header, RTL/LTR/theme chrome, capability-gated navigation | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` |
| `backend/apps/accounts/templates/accounts/console_queue.html` | Restaurant onboarding queue (GET filter `state`, pagination `30`/page, status/publication badges, link to detail) + `create` form | **Read/filter/paginate:** `/admin/restaurants` (`src/components/dashboard/restaurants-queue.tsx`). **Create draft write:** deferred to `#131` (explicit link to legacy fallback until then). |
| `backend/apps/accounts/templates/accounts/console_detail.html` | Restaurant detail (bilingual profile, contact info, review state, warnings, revision, publication/suspension status, active owners, delivery/drivers links) + edit/submit/approve/return/publish/suspend/restore/invite/remove forms | **Read view:** `/admin/restaurants/[id]` (`src/components/dashboard/restaurant-detail.tsx`). **All mutations:** deferred to `#131–#134` (legacy fallback link preserved). |
| `backend/apps/accounts/templates/accounts/console_fields.html` | Shared hidden CSRF + `grant_id` + `restaurant_id` + `revision` form fragment | Read-only in `#128`. Replaced on write endpoints by `X-CSRFToken` header + JSON body `{ grant_id, revision }` through the same-origin proxy in `#131–#134`. No HTML fragment port needed. |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, and `operations` capability (`grant.can_manage or grant.operations`).
- **Denied:**
  - Unauthenticated, expired/revoked session, revoked grant, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - Customer, restaurant, driver, unverified MFA platform session, `support`-only, `finance`-only, or native `Bearer` session: **`403 {"error": "forbidden"}`**.
  - All responses carry **`Cache-Control: private, no-store`**.
- **Flutter/native compatibility:** Existing `/auth/session`, customer, restaurant, driver, and native APIs are untouched.

## Reads, Filters, and Bounded Pagination

| Operation | Endpoint | Auth / Checks | Query / Path Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| Queue read | `GET /api/v1/staff/restaurants` | `console_denial("operations")` | `state` (`"" \| draft \| submitted \| returned \| approved`), `page` (`1..10000`, default `1`), `page_size` (`1..50`, default `30`); rejects unknown or duplicate params | `{ items, page, page_size, total_count, total_pages, has_next, has_previous, state, states }` ordered identically to `console.py` (`submitted` first, `application__updated_at`, `id`) | `400` (`invalid_query`, `invalid_state`, `invalid_page`, `invalid_page_size`), `401`, `403`, `405` |
| Detail read | `GET /api/v1/staff/restaurants/{restaurant_id}` | `console_denial("operations")` | `restaurant_id` (UUID); rejects query params | `{ id, slug, title, state, state_label, revision, published, suspended, pending_publication, reason, warnings, name_en, name_ar, description_en, description_ar, email, phone, updated_at, owners, service_links }` (no password hashes, tokens, session IDs, or unrelated user fields) | `400` (`invalid_query`), `401`, `403`, `404` (`not_found`), `405` |

## Actions (Deferred — Never Redirected or Replayed)

- `create`, `save`, `submit`, `return`, `approve`, `publish`, `unpublish`, `suspend`, `restore`, `invite_owner`, `remove_owner` remain exclusively on `POST /api/v1/staff/console` until `#131–#134`.
- `maybe_redirect_console` in `backend/apps/accounts/console.py` redirects **only** `GET`/`HEAD` HTML navigations when `onboarding` is enabled and **never** redirects or replays `POST`/`PUT`/`PATCH`/`DELETE` or JSON/CSV requests.
- `src/app/api/v1/[...path]/route.ts` forwards `GET /api/v1/staff/restaurants` and `GET /api/v1/staff/restaurants/<uuid>` (`DELETE` rejected `404`; `POST` rejected `405` by Django).

## Incoming Links and Safe Deep-Link Preservation

- `/admin` overview card and sidebar link (`restaurants` section in `backend/apps/accounts/overview.py`) resolve via `resolveConsoleHref("onboarding", rollout_groups, "/admin/restaurants", "/api/v1/staff/console")`.
- Legacy `GET /api/v1/staff/console?state=<state>&page=<page>` redirects (when `onboarding` is on) to `/admin/restaurants?state=<state>&page=<page>`, dropping sensitive/unknown query params.
- Legacy `GET /api/v1/staff/console?restaurant_id=<uuid>` redirects (when `onboarding` is on) to `/admin/restaurants/<uuid>` with zero forwarded query params.
- `/admin/restaurants` preserves only `state`, `page`, and `page_size` across deep links, reload, detail links (`?state=...&page=...`), and back-to-queue links.
- Deep links to `/admin/restaurants` or `/admin/restaurants/<uuid>` pass through `resolveDashboardReturnTo` during `/sign-in` and MFA verification without leaking sensitive params or prepending static `/en`/`/dark` prefixes.

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console` renders legacy HTML (`200 text/html`), `/admin` links to `/api/v1/staff/console`, and `/admin/restaurants` still works directly when authorized.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=onboarding`): `/api/v1/staff/console` issues safe `302` (`Cache-Control: private, no-store`, `Vary: Accept, Cookie`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`) to `/admin/restaurants` or `/admin/restaurants/<uuid>`; `?format=json` and `POST` are never redirected (`backend/apps/accounts/tests/test_rollout.py`).
- Revert by removing `onboarding` from `DASHBOARD_ROLLOUT_GROUPS` (no DB rollback required).

## Acceptance Tests

- OpenAPI + Django PostgreSQL contract suite: `backend/apps/accounts/tests/test_restaurants_queue_contract.py` (`check_get_response`, `private, no-store`, `401`/`403`/`404`/`400`/`405`, server-side paging >30 rows, invalid filters, empty match, private-field omission, HTML substitution rejection).
- Legacy HTML + rollout regression suite: `backend/apps/accounts/tests/test_console.py`, `backend/apps/accounts/tests/test_rollout.py`, `backend/apps/accounts/tests/test_onboarding.py`.
- Playwright end-to-end suite: `e2e/identity-onboarding-queue.spec.ts` (filter, paginate, open detail, return preserving `state` & `page`, reload, deep link, invalid filter alert, empty match, stale-response cancellation on rapid filter switch, restricted support-only reviewer denied, AR/EN + light/dark + 390/768/1440 zero horizontal overflow, bounded single fetch per view).
