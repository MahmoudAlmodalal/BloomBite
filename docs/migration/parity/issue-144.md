# Migration Parity Checklist — Ticket #144 (Manage Drivers, Fleets and Associations)

Parent epic: **#121**
Rollout group: **`delivery`** (`DASHBOARD_ROLLOUT_GROUPS=delivery`, default **`off`**)
Legacy HTML retained until cutover **#163** (`/api/v1/staff/console/drivers`).

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Deferral |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform header, RTL/LTR/theme chrome, capability-gated navigation | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` |
| `backend/apps/delivery/templates/delivery/drivers.html` | Roster list (`Grant(role="driver")` active/verified/non-closed users), `fleet` filter (`""`, `pending`, `platform`, `<restaurant_uuid>`), `platform_enabled`/`merchant_enabled` paused notices, per-driver `approve` / `change fleet` / `suspend` POST form with CSRF, `grant_id`, `driver_id`, `revision`, `fleet`, `action` | **Drivers & Fleets unified route:** `/admin/drivers` (`src/app/(dashboard)/admin/drivers/page.tsx` + `roster-manager.tsx`). Default view `?view=drivers` consumes `GET /api/v1/staff/drivers` and mutates via `POST /api/v1/staff/drivers`. Fleets view `?view=fleets` consumes `GET /api/v1/staff/fleets` and mutates associations via the same `POST /api/v1/staff/drivers`. |
| `backend/apps/delivery/templates/delivery/fleets.html` | Shared `<option>` list (`platform` + `Restaurant.objects.order_by("slug")`) used in both filter select and per-driver fleet selector | Replaced by `fleets[]` (`StaffRosterFleetOption` / `StaffRosterFleetSummary`) JSON arrays returned by `GET /api/v1/staff/drivers` and `GET /api/v1/staff/fleets`. |
| `backend/apps/delivery/drivers.py` (`roster`, `_drivers`, `_update`, `_snapshot`) | Legacy HTML handler (`staff/console/drivers`), session/permission guard (`console_denial(request, "operations")`), optimistic lock on `grant.revision`, self-edit `403`, driver session revocation, `available=False` reset, `OperatorEvent` audit (`driver_approve` / `driver_suspend`) | **Reused directly without editing `drivers.py`:** `backend/apps/delivery/roster_api.py` wraps `drivers._drivers()` and `drivers._update(adapter)` using a `QueryDict` adapter (exact same pattern as `staff_admin_api.py`), preserving legacy HTML guards, locking, session revocation, and audit logs unchanged. |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, and `operations` capability (`grant.can_manage or grant.operations`).
- **Denied:**
  - Anonymous, expired/revoked session, revoked grant, closed/unverified user, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - `support`-only, `finance`-only, unverified MFA platform session, native `Bearer` session, customer, restaurant owner/manager/kitchen (even for their own restaurant's fleet), driver: **`403 {"error": "forbidden"}`**.
- **CSRF & Scope Discipline:**
  - `POST /api/v1/staff/drivers` enforces Django CSRF (`X-CSRFToken`), `application/json`, and `core.require_scope(request, "operations")` checking `grant_id` matches the active session grant (`403` otherwise).
  - Self-modification (`grant.user_id == request.identity.pk`) is rejected **`403 {"error": "forbidden"}`** and action controls are omitted in the UI.
- **Cache & Method Discipline:**
  - All JSON responses set **`Cache-Control: private, no-store`**.
  - Unsupported HTTP methods return **`405 {"error": "method_not_allowed"}`**.
- **Flutter / Native Compatibility:**
  - Existing `/api/v1/delivery/driver`, `/api/v1/delivery/location`, `/api/v1/workspace/delivery`, `/api/v1/auth/session`, and native Bearer APIs are completely untouched.

## Reads, Filters, Actions, and Outputs

| Operation | Endpoint | Auth / Checks | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| List drivers & roster filters | `GET /api/v1/staff/drivers` | `console_denial(request, "operations")` | Query: `fleet` (`"" \| pending \| platform \| <uuid>`), `status` (`"" \| pending \| approved \| suspended`), `page` (`1..10000`, default `1`), `page_size` (`1..50`, default `30`); rejects unknown/duplicate keys | `StaffRosterDriverList`: `{ current_grant_id, current_user_id, items[], fleets[], platform_enabled, merchant_enabled, page, page_size, total_count, total_pages, has_next, has_previous, fleet, status, links }` | `400` (`invalid_query`, `invalid_fleet`, `invalid_status`, `invalid_page`, `invalid_page_size`), `401`, `403`, `405` |
| List fleets & coverage | `GET /api/v1/staff/fleets` | `console_denial(request, "operations")` | Query: `fleet` (`"" \| pending \| platform \| <uuid>`); rejects unknown/duplicate keys | `StaffRosterFleetList`: `{ current_grant_id, current_user_id, platform_enabled, merchant_enabled, pending_count, fleets[], selected_fleet, selected_drivers[], assignable_drivers[], fleet, links }` | `400` (`invalid_query`, `invalid_fleet`), `401`, `403`, `404` (`fleet_not_found`), `405` |
| Approve / reassign / suspend driver | `POST /api/v1/staff/drivers` | `console_denial(request, "operations")` + CSRF + `grant_id` scope | JSON: `{ grant_id, driver_id, revision, action: "approve" \| "suspend", fleet }`; rejects missing/extra keys and non-JSON | `StaffRosterUpdateResponse`: `{ item, action, platform_enabled, merchant_enabled, target_fleet }` | `400` (`invalid`, `invalid_action`, `invalid_fleet`, `invalid_change`), `401`, `403` (`forbidden`), `409` (`conflict`), `405` |

### Known Incoming Links

- `backend/apps/accounts/overview.py` (`drivers` section): `group="delivery"`, `href="/admin/drivers"`, `legacy_href="/api/v1/staff/console/drivers"`.
- `backend/apps/accounts/templates/accounts/console_detail.html` & `src/components/dashboard/restaurant-detail.tsx` (`service_links.drivers_href`): `/api/v1/staff/console/drivers?fleet=<restaurant_uuid>`.
- `backend/apps/orders/templates/orders/dispatch.html` (and `test_dispatch.py`): links to `/api/v1/staff/console/drivers`.

### Safe GET Context Preservation

- View mode (`view=drivers|fleets`), fleet filter (`fleet=pending|platform|<uuid>`), driver status filter (`status=pending|approved|suspended`), `page`, and `page_size` stay in `/admin/drivers` query parameters (no dynamic UUID path segments).
- Links from Drivers view to Fleets view carry `?view=fleets&fleet=<key>`, and links from Fleets view back to Drivers view carry `?view=drivers&fleet=<key>`.
- Existing `resolveDashboardReturnTo` strips sensitive params (`token`, `email`, `grant_id`, `csrfmiddlewaretoken`, etc.) on `/sign-in` and MFA redirects while preserving safe GET context.

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console/drivers` serves legacy HTML (`200 text/html`), `/admin` overview points `drivers` to `/api/v1/staff/console/drivers`, and `/admin/drivers` works directly when authorized.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=delivery`): legacy `GET`/`HEAD` HTML navigations redirect (`302`, `private, no-store`) to `/admin/drivers` preserving safe `?fleet=...`. `POST` requests are never redirected or replayed.
- Rollback removes `delivery` from `DASHBOARD_ROLLOUT_GROUPS` with zero database rollback.
- UI exposes explicit fallback links to `/api/v1/staff/console/drivers` (with `?fleet=` when filtered), `/api/v1/staff/console/delivery?restaurant_id=<uuid>` (for merchant fleets), and `/api/v1/staff/console/dispatch`.

## Missing Parity / Deferred Items

- No separate `Fleet` database model exists in BloomBite; fleets are represented by `"platform"` (`Driver.restaurant=None`) and merchant `Restaurant` records (`Driver.restaurant=<Restaurant>`). No DB migration is performed.
- Platform/merchant fleet pause switches (`PLATFORM_DRIVERS_ENABLED`, `MERCHANT_DRIVERS_ENABLED`) remain deployment configuration (read-only status banners in UI).
- Restaurant delivery zones/terms remain in `/api/v1/staff/console/delivery?restaurant_id=<uuid>` (`#143`), and live trip dispatch remains in `/api/v1/staff/console/dispatch` (`#140`).
- Driver invitations remain in onboarding/staff invitation flows; only accepted active driver grants appear in the roster (matching legacy `drivers.html`).

## Acceptance Tests & Provisioned Fixtures

- **OpenAPI + Django PostgreSQL contract suite:** `backend/apps/delivery/tests/test_roster_contract.py`
  - Imports `SPEC` from `apps.catalog.tests.api.helpers` against merged OpenAPI spec (no patching).
  - Covers anonymous/revoked/mismatched `X-Identity-ID` (`401`), support/finance/restaurant-owner/driver/unverified-MFA/native-Bearer (`403`), CSRF enforcement, `private, no-store`, `405`, driver list filtering/pagination, fleet coverage aggregation, invalid associations (`fleet="invalid"`, `"pending"`, unknown UUID, non-driver `driver_id`, no-op same-fleet approve, suspend pending/suspended), conflicting edits (stale `revision` -> `409`), out-of-scope `grant_id` / self-edit (`403`), session revocation (driver grant only), `available=False` reset, `OperatorEvent` audit logs, and Flutter `/api/v1/delivery/driver` compatibility.
- **Playwright E2E suite:** `e2e/identity-roster.spec.ts`
    - `roster-agent@example.test`: `platform` grant with `operations=True` (`language="en"`, `theme="light"`).
    - `roster-restricted@example.test`: `platform` grant with `support=True` only (`operations=False`, `can_manage=False`, `language="en"`, `theme="light"`).
  - **Driver & fleet fixtures:** Uses existing seeded restaurants (`samboro-ramen`, `quote-cafe`, `other`) plus existing seeded drivers (`cafe-rider@example.test`, `platform-rider@example.test`) and ideally a pending driver grant (or provisioned via `seed-roster` fixture if desired) so approval, reassignment across both Drivers and Fleets views, suspension, and reload coverage verification run cleanly against real Django + PostgreSQL.
  - Verifies AR/EN and light/dark themes across 390/768/1440, keyboard focus & Escape on dialogs, >=48px touch targets, loading/empty/denied/retry states, visual regression screenshots, conflict/uncertain-write recovery (recheck before retry), and bounded single fetches without duplicates.
