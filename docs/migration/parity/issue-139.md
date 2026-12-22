# Migration Parity Checklist — Ticket #139 (Operate the Live Kitchen Display in the Workspace)

Parent epic: **#121**
Route: **`/workspace/kitchen`** (restaurant-only inside `WorkspaceShell`)
Fallback retained during rollout: existing **`KitchenQueue`** mounted inside **`/account`** (and localized variants).

## Legacy Surface Mapped

| Existing Surface | Role Before Migration | Next.js Workspace Replacement / Reuse |
| --- | --- | --- |
| `src/components/identity/workspaces.tsx` (`<KitchenQueue />` on `/account`) | Restaurant owner, manager, and kitchen staff monitor incoming order alerts, filter orders, accept with prep time, decline with reason, and advance preparation stages (`accepted -> preparing -> ready`) | `/workspace/kitchen` (`src/app/(dashboard)/workspace/kitchen/page.tsx`, `kitchen-workspace.tsx`, `kitchen-workspace.module.css`) **reusing `src/components/identity/kitchen-queue.tsx` directly** inside `WorkspaceShell` |
| `src/components/identity/identity.module.css` (`.card` descendant rules) | Provided base button, label, input, focus-visible, disabled, alert, and status styling for `KitchenQueue` on `/account` | Scoped wrapper styles in `kitchen-workspace.module.css` using strictly Figma tokens (`src/styles/figma-tokens.css`) and logical CSS |
| `backend/apps/orders/kitchen_views.py` | Authoritative Django order queue and stage transitions with `select_for_update`, optimistic status checks, and `require_scope("kitchen")` | **Reused unchanged** — zero backend or contract duplication |
| `backend/apps/alerts/views.py` | Read-only, grant-scoped localized kitchen alerts derived from committed orders (`new-order:{order_id}`) | **Reused unchanged** — zero backend or contract duplication |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active **`restaurant`** grant and `member_role` in **`owner`**, **`manager`**, or **`kitchen`** (`backend/apps/accounts/core.py` `require_scope("kitchen")`).
- **Denied:**
  - Unauthenticated, expired/revoked session, revoked grant, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`** (`WorkspaceShell` redirects to `/sign-in?returnTo=/workspace/kitchen`).
  - Driver grant (`scope.role === "driver"`): `WorkspaceShell` renders workspace frame, and `/workspace/kitchen` enforces restaurant-only access with `AccessDeniedState` (`403`) without mounting `KitchenQueue` or calling kitchen/alert APIs.
  - Customer grant or no active restaurant/driver grant: `WorkspaceShell` renders `AccessDeniedState` (`403`) or `select_workspace`.
  - Platform grant (with or without MFA): rejected by Django kitchen/alert endpoints with **`403 {"error": "forbidden"}`**; switching to a platform grant without MFA routes through `PlatformMfaCard`.
  - Missing or mismatched `grant_id`: **`403 {"error": "forbidden"}`**.
  - Missing/invalid CSRF token on cookie-session `POST`: **`403`** (`csrf_protect`).
  - Cross-restaurant order ID on `accept`/`decline`/`stage` or `alerts/open`: **`404 {"error": "order_not_found"}`**.
  - All responses from alerts/proxy carry **`Cache-Control: private, no-store`**.

## Reads, Actions, Filters, and Outputs

All browser requests pass through the same-origin proxy (`src/app/api/v1/[...path]/route.ts`) with cookie credentials and `X-Identity-ID` (and `X-CSRFToken` on mutations).

| Operation | Endpoint | Auth / CSRF | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| List kitchen orders | `GET /api/v1/workspace/orders` | `endpoint("GET", "restaurant")` + `require_scope("kitchen")` | Query: `grant_id` (required), `scope` (`active \| awaiting_acceptance \| accepted \| preparing \| ready \| past \| all`, default `active`) | `{ orders: KitchenOrder[] }` ordered `awaiting_acceptance` first, then `created_at`, `id`; includes `pickup_code` only for `ready` + `assigned` | `400` (`invalid`), `401`, `403`, `405` |
| List live alerts | `GET /api/v1/workspace/alerts` | `endpoint("GET", "restaurant")` + `require_scope("kitchen")` | Query: `grant_id` (required), `locale` (`en \| ar`, optional) | `{ alerts: KitchenAlert[], server_time }` deduplicated per committed `awaiting_acceptance` order | `400` (`invalid`, `invalid_locale`), `401`, `403`, `405` |
| Open alert | `GET /api/v1/workspace/alerts/open` | `endpoint("GET", "restaurant")` + `require_scope("kitchen")` | Query: `grant_id` (required), `order_id` (UUID, required), `locale` (`en \| ar`, optional) | `{ alert, order, actionable }` re-checked live in Django | `400` (`invalid`, `invalid_locale`), `401`, `403`, `404` (`order_not_found`), `405`, `409` (`order_expired`) |
| Accept order | `POST /api/v1/workspace/orders/{order_id}/accept` | `endpoint("POST", "restaurant")` + `require_scope("kitchen")` + CSRF | JSON: `{ grant_id, prep_time_minutes (1..240 int), pickup_address? (<=240) }` | Serialized `KitchenOrder` (`accepted`, creates `Trip` and `OrderEvent`) | `400` (`invalid`, `invalid_prep_time`), `401`, `403`, `404`, `405`, `409` (`invalid_transition`, `order_expired`, `conflict`) |
| Decline order | `POST /api/v1/workspace/orders/{order_id}/decline` | Same as above | JSON: `{ grant_id, reason (1..500 trimmed) }` | Serialized `KitchenOrder` (`rejected`, `delivery_status: "cancelled"`, `auto_reverse`, `OrderEvent`) | `400` (`invalid`, `reason_required`), `401`, `403`, `404`, `405`, `409` (`invalid_transition`, `order_expired`, `conflict`) |
| Advance stage | `POST /api/v1/workspace/orders/{order_id}/stage` | Same as above | JSON: `{ grant_id, status: "preparing" \| "ready" }` | Serialized `KitchenOrder` (with `pickup_code` when `ready` + `assigned`) | `400` (`invalid`, `invalid_stage`), `401`, `403`, `404`, `405`, `409` (`invalid_transition`, `conflict`) |

### Contract Gap Closure (#121 / #139)

- Documented all six existing kitchen/alert endpoints in `docs/backend/kitchen-workspace.yaml` (fragment with top-level `paths` and `components.schemas` only, no shared file edits):
  - `GET /workspace/orders` (`listKitchenOrders`)
  - `POST /workspace/orders/{order_id}/accept` (`acceptKitchenOrder`)
  - `POST /workspace/orders/{order_id}/decline` (`declineKitchenOrder`)
  - `POST /workspace/orders/{order_id}/stage` (`advanceKitchenOrderStage`)
  - `GET /workspace/alerts` (`listKitchenAlerts`)
  - `GET /workspace/alerts/open` (`openKitchenAlert`)
- Added `src/components/identity/kitchen-api.ts` wrapping `createClient<paths>` from `openapi-fetch` and `@/lib/api.generated` for all six endpoints while preserving cookie credentials, `cache: "no-store"`, `X-Identity-ID`, `auth/csrf` -> `X-CSRFToken` on mutations, and `RequestError` semantics.
- Updated `src/components/identity/kitchen-queue.tsx` to use `kitchen-api.ts` and generated schema types instead of local manual types and raw `api(...)` calls, keeping all polling, deduplication, stale-response guards, grant-switch isolation, 409 refresh, and uncertain-write no-replay behavior unchanged.
- Added independent OpenAPI exchange tests using `SPEC` from `apps.catalog.tests.api.helpers` in `backend/apps/accounts/tests/test_workspace_kitchen.py` (`test_kitchen_orders_and_actions_openapi_contract` and `test_kitchen_alerts_openapi_contract`).
- **Pending integrator step:** Merge `docs/backend/kitchen-workspace.yaml` into `docs/backend/openapi.yaml`, run `npm run api:generate`, and run integrated `tsc`, `lint`, build, Playwright, and pytest DB suites.

## Competing Decisions, Reconnect, and Never-Replay Rules

- Competing staff actions (`accept`, `decline`, `stage`) are serialized in Django via `select_for_update()` inside `transaction.atomic()`. Losers receive `409` (`invalid_transition` / `conflict` / `order_expired`).
- On `409` or `404`, `KitchenQueue` refreshes `GET /api/v1/workspace/orders` using the current `scopeRef.current` without duplicating decisions.
- On uncertain writes (network error or `5xx`), `KitchenQueue` **never** retries or replays the `POST`; it warns the staff member to verify the refreshed queue and issues a read-only `GET /api/v1/workspace/orders` to recheck Django state.
- On `online` reconnect, `KitchenQueue` refreshes both alerts and orders (when no mutation is in flight) so cancellations, expiries, or competing updates made while offline reconcile immediately.
- On grant switch inside `WorkspaceShell`, active requests are aborted, `scope` is cleared immediately (unmounting `/workspace/kitchen` children), and `KitchenQueue` is keyed by `${session.id}-${activeGrant.id}` plus guarded by `mountedRef` so stale responses/errors/alerts from the previous grant can never leak or redirect.

## Incoming Links, Safe GET Context, and Rollout Fallback

- Unauthenticated navigation to `/workspace/kitchen?...` passes through `dashboardPathFromLocation` / `resolveDashboardReturnTo`, preserving only safe non-sensitive parameters and stripping `token`, `email`, `grant_id`, etc.
- No server-side write redirects or replays exist for kitchen mutations.
- `/workspace/kitchen` renders links to `/workspace` (overview) and `accountHref` (existing `/account` kitchen queue fallback preserving `?returnTo=/workspace/kitchen`).
- Rollback requires no DB migration: staff continue operating the identical queue in `/account` at any time.

## Verification Coverage

- **Existing Django suites:** `backend/apps/orders/tests/test_kitchen_queue.py`, `backend/apps/alerts/tests/test_alerts.py`, `backend/apps/orders/tests/test_cancellation.py`, `backend/apps/orders/tests/test_expiry_and_console.py`.
- **Added Django suite:** `backend/apps/accounts/tests/test_workspace_kitchen.py` (driver/customer/platform/MFA denials, mismatched `X-Identity-ID` and `grant_id`, cross-restaurant isolation, cookie CSRF checks, `Cache-Control: private, no-store`, query/method validation, and independent OpenAPI exchange tests using `SPEC`).
- **Existing Playwright suites:** `e2e/identity-order-kitchen.spec.ts`, `e2e/identity-alerts.spec.ts`.
- **Added Playwright suite:** `e2e/identity-workspace-kitchen.spec.ts` (deep-link returnTo sanitization, `/workspace` -> `/workspace/kitchen` permitted journey, customer tracking verification, reload & reconnect reconciliation, uncertain write no-replay, competing staff 409 & stale alert handling, driver 403 isolation, workspace grant switch clearing, bounded fetches, AR/EN + light/dark + 390/768/1440 checks).
