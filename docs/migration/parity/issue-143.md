# Migration Parity Checklist — Ticket #143 (Dispatch Orders and Track Delivery Progress)

Parent epic: **#121**
Rollout group: **`delivery`** (`DASHBOARD_ROLLOUT_GROUPS=delivery`, default **`off`**)
Legacy HTML retained until cutover **#163**.

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Reuse |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform chrome, RTL/LTR/theme, capability-gated links (`Dispatch`, `Drivers`) | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` |
| `backend/apps/orders/templates/orders/dispatch.html` | Platform pre-pickup dispatch queue (`trips`, `drivers`, `offers`, `assignment`), auto-refresh (`15s`), and POST forms (`offer`, `withdraw`, `release`, `reassign`) | `/admin/delivery` (`src/app/(dashboard)/admin/delivery/page.tsx` + `dispatch-console.tsx`) consuming `GET`/`POST /api/v1/staff/dispatch` |
| `backend/apps/orders/dispatch.py` | `platform_dispatch` HTML view, `_queue(mode, restaurant_id)`, `merchant_dispatch` JSON API | Reuses `_queue("platform")` and `fleet_orders`/`expire_offers` in `backend/apps/delivery/dispatch_api.py`. `merchant_dispatch` and `platform_dispatch` remain untouched. |
| `backend/apps/orders/offers.py` | `dispatch_action(request, mode, restaurant_id)` with `select_for_update` serialization on `Order` & `Driver`, offer expiry, and state validation | Reused directly by `POST /api/v1/staff/dispatch` for `offer`, `withdraw`, `release`, and `reassign`. |
| `backend/apps/delivery/templates/delivery/console.html` | Platform restaurant delivery zones & fees console (create/edit rectangular zones, priority, enabled toggle, platform/merchant mode terms) | `/admin/delivery?tab=zones&restaurant_id=<uuid>` consuming `GET`/`POST /api/v1/staff/delivery-zones` |
| `backend/apps/delivery/console.py` | `delivery_console` HTML view, `ZoneForm`, `OptionForm`, `_editor`, `_snapshot`, `_save` (optimistic `revision`, `delivery_priority_per_restaurant`, `audit.record("delivery_zone")`) | Shared extraction: `zone_snapshot(zone)` and `save_zone(request, zone, data)` reused by both `delivery_console` and `dispatch_api.py`. Legacy `console_denial` and `render_console` guards stay untouched. |

## Roles, Workspaces, and Access Control

- **Platform Dispatch (`GET` / `POST /api/v1/staff/dispatch`):**
  - **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, `operations` capability (`can_manage` or `operations`), and `PLATFORM_DRIVERS_ENABLED=True`.
  - **POST extra checks:** CSRF token (`X-CSRFToken`), `Content-Type: application/json`, matching `grant_id` rechecked under `core.require_scope(request, "operations")`.
  - **Denied:**
    - Anonymous, expired/revoked session, revoked grant, closed/unverified user, mismatched `X-Identity-ID` -> `401 {"error": "unauthorized"}`.
    - `support`-only, `finance`-only, unverified MFA platform session, native `Bearer` session, customer, restaurant, driver -> `403 {"error": "forbidden"}`.
    - `PLATFORM_DRIVERS_ENABLED=False` -> `403 {"error": "dispatch_disabled"}` (exact match to legacy `platform_dispatch`).
- **Platform Delivery Zones (`GET` / `POST /api/v1/staff/delivery-zones`):**
  - **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, and `operations` capability (`can_manage` or `operations`). **Independent** of `PLATFORM_DRIVERS_ENABLED`.
  - **POST extra checks:** CSRF token, `Content-Type: application/json`, matching `grant_id` under `core.require_scope(request, "operations")`.
  - **Denied:** Same `401` / `403` rules as above.
- **Privacy & Cache Discipline:**
  - All JSON responses set `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`.
  - Dispatch responses never expose customer email, phone, destination address, or coordinates.
  - Non-`GET`/`POST` methods return `405 {"error": "method_not_allowed"}`.
- **Flutter / Native Compatibility:**
  - Native `/delivery/driver`, `/delivery/offers`, `/delivery/pickup`, `/delivery/cases`, `/delivery/complete`, `/delivery/location`, `/delivery/coverage`, `/workspace/dispatch`, and `/workspace/delivery` are untouched.

## Reads, Filters, Actions, and Outputs

| Operation | Endpoint | Parameters / Body | Outputs | Errors |
| --- | --- | --- | --- | --- |
| Read dispatch queue & active progress | `GET /api/v1/staff/dispatch` | Optional query: `status` (`"" \| unassigned \| offered \| assigned \| ready`), `q` (<=80 chars). Rejects unknown/duplicate params. | `{ current_grant_id, platform_enabled, trips[], in_progress[], drivers[], links }` (each trip carries `id`, `order_id`, `reference`, `order_status`, `delivery_status`, `trip_status`, `prep_time_minutes`, `restaurant_name`, `restaurant_slug`, `created_at`, `offers[]`, `assignment`) | `400` (`invalid_query`, `invalid_status`), `401`, `403` (`forbidden`, `dispatch_disabled`), `405` |
| Dispatch write | `POST /api/v1/staff/dispatch` | JSON: `{ grant_id, trip_id, action, driver_id?, offer_id? }`; `action` in `offer \| withdraw \| release \| reassign`. | `{ ok: true, action, trip_id, trip, current_grant_id, platform_enabled, trips[], in_progress[], drivers[], links }` | `400` (`invalid`), `401`, `403` (`forbidden`, `dispatch_disabled`), `404` (`trip_not_found`), `405`, `409` (`dispatch_conflict`, `retry`) |
| Read delivery zones | `GET /api/v1/staff/delivery-zones` | Optional query: `restaurant_id` (UUID), `q` (<=80 chars restaurant filter). Rejects unknown/duplicate params. | `{ current_grant_id, restaurant, zones[], restaurants[], currencies[], links }` | `400` (`invalid_query`), `401`, `403`, `404` (`restaurant_not_found`), `405` |
| Save delivery zone | `POST /api/v1/staff/delivery-zones` | JSON: `{ grant_id, restaurant_id, zone_id?, revision?, name, priority, enabled, south, north, west, east, options: { platform, merchant } }`. | `{ ok: true, zone, current_grant_id, restaurant, zones[], restaurants[], currencies[], links }` | `400` (`invalid`), `401`, `403`, `404` (`restaurant_not_found`, `zone_not_found`), `405`, `409` (`duplicate_priority`, `zone_changed`, `retry`) |

### Safe GET Context Preservation

- `/admin/delivery` preserves `tab` (`dispatch` | `zones`), `status`, `q`, and `restaurant_id` (query params only, no dynamic UUID segments).
- Deep link to zones from a restaurant page: `/admin/delivery?tab=zones&restaurant_id=<uuid>`.
- `resolveDashboardReturnTo` strips sensitive params (`email`, `token`, `grant_id`, `csrfmiddlewaretoken`, etc.) during `/sign-in` and MFA redirects while keeping safe GET filter params and `restaurant_id`.
- Uncertain writes never auto-retry; the UI prompts the operator to refresh and verify current authoritative state first.

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console/dispatch` and `/api/v1/staff/console/delivery?restaurant_id=<uuid>` render legacy HTML (`200 text/html`), while `/admin/delivery` operates directly when authorized.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=delivery`): safe `GET`/`HEAD` HTML navigations redirect (`302`, `private, no-store`) to `/admin/delivery` or `/admin/delivery?tab=zones&restaurant_id=<uuid>`. `POST` writes are never redirected or replayed.
- Revert by removing `delivery` from `DASHBOARD_ROLLOUT_GROUPS`; no schema or data rollback needed.

## Missing Parity / Deferred Items

- Driver roster management (`/api/v1/staff/console/drivers` -> `/admin/drivers`) belongs to **#144**.
- Merchant owner delivery mode selection (`/api/v1/workspace/delivery` -> `/workspace/zones`) belongs to **#140**.
- Merchant dispatch console (`/api/v1/workspace/dispatch`) remains unchanged JSON API.
- Visual regression baselines are left uncaptured locally because browser/DB runs are coordinated externally.

## Acceptance Tests & Provisioned Fixtures

- **Django / PostgreSQL / OpenAPI contract tests:** `backend/apps/delivery/tests/test_dispatch_contract.py` (imports `SPEC` from `apps.catalog.tests.api.helpers` against merged spec, zero patching).
  - Covers `401`/`403`/`404`/`405`/`400`/`409`, MFA, native Bearer, `X-Identity-ID`, CSRF enforcement, `dispatch_disabled`, offer/withdraw/release/reassign lifecycle, unavailable driver rejection, concurrent two-operator race (`ThreadPoolExecutor` + `Barrier`), in-progress tracking without PII, delivery zone CRUD/optimistic revision/duplicate priority/audit log, and legacy HTML regression checks.
- **Playwright E2E spec:** `e2e/identity-dispatch.spec.ts`
    - `dispatch-agent@example.test`: `platform` grant with `operations=True` (`can_manage=False`, `support=False`, `finance=False`).
    - `dispatch-restricted@example.test`: `platform` grant with `support=True` only (`operations=False`, `can_manage=False`, `finance=False`).
    - `PLATFORM_DRIVERS_ENABLED=True`, `MERCHANT_DRIVERS_ENABLED=True`, at least one restaurant, one pre-pickup platform trip, and one available platform driver (or gracefully asserts empty-driver state if unseeded).
  - Covers permitted dispatch + reload persistence + zones tab + denied restricted account + AR/EN + light/dark + phone/tablet/desktop overflow + keyboard focus + touch target + bounded fetches without duplicates + visual snapshots.
