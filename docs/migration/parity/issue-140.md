# Migration Parity Checklist — Ticket #140 (Manage Delivery Zones & Verify Checkout Coverage)

Parent epic: **#121**
Rollout group: **`workspace`** (default **`off`**; legacy `/account` workspace editor retained until cutover **#163**).
Platform boundary/fee console (`/api/v1/staff/console/delivery`) remains in Django until its separate platform migration.

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Flow | Next.js Replacement / Deferral |
| --- | --- | --- |
| `src/components/identity/restaurant.tsx` (`DeliveryAreas` / `ZoneEditor`) | Restaurant owner delivery mode selector mounted inside `/account` (`Workspaces` → `RestaurantWorkspace`) | **`/workspace/zones`** (`src/app/(dashboard)/workspace/zones/page.tsx` + `workspace-zones.tsx` + reusable `src/components/identity/zones.tsx`) consuming existing `GET`/`POST /api/v1/workspace/delivery`. Legacy `/account` editor remains untouched and usable as fallback. |
| `backend/apps/delivery/templates/delivery/console.html` (`GET/POST /api/v1/staff/console/delivery`) | Platform operations boundary (`south`/`north`/`west`/`east`), `priority`, `enabled`, and mode terms (`fee`, `minimum_subtotal`, `currency`) editor | **Platform-only, not migrated here.** Retains valid input on invalid boundaries in Django `console.py` (`400` / `409`). Remains accessible to platform operations staff via `/api/v1/staff/console/delivery?restaurant_id=<uuid>`. |
| `POST /api/v1/delivery/coverage` and `POST /api/v1/account/coverage` | Public temporary checkout coverage and customer saved-address coverage checks against `visible_restaurants()` | Existing checkout/restaurant coverage flows (`/en/checkout?demo=1`, `/en/restaurants/<slug>`) remain authoritative and unchanged. Verified against eligible and ineligible addresses. |

## Roles, Workspaces, and Access Control

- **Contract gap noted honestly:** The ticket prose references "restaurant managers", whereas the existing Django endpoint (`backend/apps/delivery/owner.py`) enforces **`require_scope(request, "owner")`** and `src/components/identity/restaurant.tsx` renders `DeliveryAreas` only when `grant.member_role === "owner"`. Platform operations staff (`can_manage || operations` with `mfa_verified=True`) remain the sole authority for boundary, priority, and fee/minimum edits in `backend/apps/delivery/console.py`.
- **Allowed on `/workspace/zones`:** Browser cookie session (`bb_session`) with active `restaurant` grant and `member_role === "owner"`.
- **Denied on `/workspace/zones`:**
  - Unauthenticated, expired/revoked session, revoked grant, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`** → UI clears device state and redirects to `/sign-in?returnTo=%2Fworkspace%2Fzones`.
  - Restaurant `manager`, restaurant `kitchen`, `driver`, `customer`, or `platform` grant: **`403 {"error": "forbidden"}`** → UI renders `AccessDeniedState` (`403`) without firing `GET /api/v1/workspace/delivery`, and clears any previous zone state.
  - Native `Bearer` requests to browser-only workspace flows or missing CSRF on cookie `POST`: enforced by Django `endpoint()` (`403` CSRF / `401` auth).
- **Cross-restaurant isolation:**
  - `POST /api/v1/workspace/delivery` queries `DeliveryZone.objects.select_for_update().get(restaurant_id=restaurant_id, pk=data["zone_id"])`; foreign restaurant `zone_id` returns **`404 {"error": "not_found"}`** and leaves coverage unchanged.
  - Frontend keys `DeliveryZonesEditor` by `${session.id}:${activeGrant.id}` and uses a request sequence guard so switching grants immediately clears previous restaurant zones and ignores stale responses.
- **MFA & CSRF:**
  - Platform console (`console.py`) requires `mfa_verified=True` and `operations` capability (`console_denial`).
  - Workspace cookie `POST /api/v1/workspace/delivery` enforces Django CSRF (`X-CSRFToken` fetched via `api("auth/csrf")` inside `src/components/identity/api.ts`).
  - Responses carry `Cache-Control: private, no-store` through `@never_cache` and the same-origin proxy (`src/app/api/v1/[...path]/route.ts`).

## Reads, Actions, Filters, and Outputs

| Operation | Endpoint | Auth / Checks | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| Read active restaurant zones | `GET /api/v1/workspace/delivery?grant_id=<id>` | `access="restaurant"`, `require_scope("owner")`, exact query key `{"grant_id"}` | `grant_id` (int) | `{ zones: [{ id, name, revision, selected_mode, options: [{ mode, fee, minimum_subtotal, currency }] }] }` ordered by `-priority` | `400` (`invalid`), `401` (`unauthorized`), `403` (`forbidden`), `405` (`method_not_allowed`) |
| Save selected delivery mode | `POST /api/v1/workspace/delivery` | `access="restaurant"`, `require_scope("owner")`, CSRF, exact keys `{"grant_id", "zone_id", "revision", "mode"}`, empty query | JSON `{ grant_id, zone_id, revision, mode }` where `mode` is `""`, `"platform"`, or `"merchant"` | Updated `{ zones: [...] }` with incremented `revision` | `400` (`invalid`), `401`, `403`, `404` (`not_found`), `409` (`delivery_unavailable` \| `delivery_changed`), `405` |
| Platform boundary/fee editor (legacy, not migrated here) | `GET/POST /api/v1/staff/console/delivery` | `access="platform"`, `console_denial("operations")`, MFA, CSRF | `restaurant_id`, optional `zone_id`, `revision`, `name`, `priority`, `enabled`, `south`, `north`, `west`, `east`, `<mode>-enabled`, `<mode>-fee`, `<mode>-minimum_subtotal`, `<mode>-currency` | HTML console (`200`), retains submitted values on invalid input | `400`, `401`, `403`, `404`, `409` (stale revision / duplicate priority) |
| Checkout coverage check (existing) | `POST /api/v1/delivery/coverage` / `POST /api/v1/account/coverage` | Public (signed confirmation) / Customer (saved address) | `{ restaurant_id, destination }` or `{ restaurant_id, address_id, revision }` | `{ eligible: false }` or `{ eligible: true, mode, fee, minimum_subtotal, currency }` | `400` (`invalid`, `unroutable_point`, `unconfirmed_destination`, `invalid_restaurant`), `401`, `403`, `503` (`coverage_unavailable`) |

- **Filters / pagination:** None on `GET /api/v1/workspace/delivery` (returns all enabled zones with at least one available option for the active restaurant, ordered by `-priority`).
- **OpenAPI / Flutter gap:** `workspace/delivery`, `delivery/coverage`, and `account/coverage` are not yet declared in `docs/backend/openapi.yaml` / `src/lib/api.generated.d.ts` (shared schema files are outside #140 ownership). Flutter compatibility is preserved because no backend endpoint signature, status code, or response payload changed.

## Incoming Links, Safe GET Context, and No Write Redirects

- Shell navigation link `href="/workspace/zones"` is wired by the coordinator in `src/components/dashboard/workspace-shell.tsx`.
- `/workspace/zones` accepts no mutable query params and links back to `/workspace` (`Workspace overview`) and `accountHref` (`Back to account`, preserving safe `returnTo`).
- Deep links to `/workspace/zones` pass through `resolveDashboardReturnTo` in `src/components/dashboard/paths.ts` during `/sign-in` without adding static `/en`/`/dark` prefixes or leaking sensitive params.
- **No write redirects or replays:** `POST /api/v1/workspace/delivery` and `POST /api/v1/staff/console/delivery` are never redirected or replayed; uncertain writes (`5xx` / network failure) prompt the user to recheck saved areas via `GET /api/v1/workspace/delivery?grant_id=<id>` before retrying.
- **Same-origin proxy:** `src/app/api/v1/[...path]/route.ts` already allows `GET`/`POST` `/api/v1/workspace/delivery` and `/api/v1/delivery/coverage`.

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): Existing `/account` `DeliveryAreas` editor and legacy `/api/v1/staff/console/delivery` continue working unchanged. `/workspace/zones` is directly accessible to authorized restaurant owners.
- Enabled (`workspace`): Coordinator wires `/workspace/zones` into `WorkspaceShell` navigation. No Django redirect moves `POST` writes, and removing `workspace` from `DASHBOARD_ROLLOUT_GROUPS` reverts cleanly with zero DB changes.

## Acceptance Test Plan & Coverage

- **Backend PostgreSQL HTTP tests:**
  - Existing: `backend/apps/delivery/tests/test_owner.py`, `backend/apps/delivery/tests/test_console.py`, `backend/apps/delivery/tests/test_coverage.py`.
  - New: `backend/apps/delivery/tests/test_workspace_zones.py` covering `private, no-store`, CSRF enforcement on cookie `POST`, `X-Identity-ID` mismatch, manager/kitchen/driver/customer denial, foreign-restaurant rejection leaving coverage unchanged, invalid query rejection, and live `coverage()` reflection after owner mode toggle.
- **Playwright E2E tests:**
  - Existing: `e2e/identity-zones.spec.ts` (`/account` editor journey), `e2e/identity-checkout-coverage.spec.ts` (eligible/ineligible checkout coverage).
  - New: `e2e/identity-workspace-zones.spec.ts` covering owner flow on `/workspace/zones` (load, select mode, verify terms, save, reload, foreign `zone_id` `404` leaves saved mode unchanged, `409` withdrawn option via `disable-delivery` fixture, bounded single `GET` fetch), restricted manager/kitchen/driver denial (`403`, zero `workspace/delivery` calls), and checkout coverage check via existing `/en/checkout?demo=1` or `/api/v1/delivery/coverage` seam.
- **Visual / responsive / i18n / theme matrix:** Wired by coordinator (`WorkspaceShell` provides AR/EN, `rtl`/`ltr`, `light`/`dark`, 390/768/1440 shell; `zones.tsx` uses only Figma-token dashboard components and logical CSS).
