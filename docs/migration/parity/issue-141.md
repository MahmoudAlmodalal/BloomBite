# Migration Parity Checklist — Ticket #141 (Driver Shift Balances by Date and Currency)

Parent epic: **#121**
Surface: **`/workspace/balance`** (driver workspace only)
Legacy/existing surface retained: `DriverBalance` inside `/account` (`src/components/identity/finance.tsx` via `Workspaces`) until cutover **#163**.

## Legacy Surface Mapped

| Existing Artifact | Role | Next.js Replacement / Reuse |
| --- | --- | --- |
| `src/components/identity/finance.tsx` (`DriverBalance`) | Embedded single-date (`start`) shift balance table inside `/account` `Finance` component for `grant.role === "driver"` | Exported and reused directly on `/workspace/balance` with optional UTC `start`/`end` range, `currency` filter, per-currency `totals_by_currency` summary, `AbortController` cancellation, and `grant_id` response verification. `/account` keeps the existing default single-date view untouched. |
| `backend/apps/finance/handovers.py` (`driver_balance`) | `GET /api/v1/delivery/balance` returning exact 2-decimal shift totals, per-trip breakdowns, pending earnings status, and `totals_by_currency` | Reused unchanged through the same-origin proxy (`/api/v1/[...path]/route.ts`). No backend route, schema, or contract changes. |
| `src/components/dashboard/workspace-shell.tsx` (`WorkspaceShell` / `useWorkspaceShell`) | Authenticated restaurant/driver shell with RTL/LTR, theme, grant switcher, abort/clear on switch, `401` sign-in redirect preserving `returnTo` | Hosts `/workspace/balance` (`src/app/(dashboard)/workspace/balance/page.tsx`). Navigation link href `/workspace/balance` is wired by the coordinator in `workspace-shell.tsx`. |

## Roles, Workspaces, and Access Control

- **Allowed:** Authenticated session (browser cookie `bb_session` or native `Bearer` token) with active `driver` grant, approved `Driver` record (`Driver.objects.approved()`), matching `grant_id` query param, and matching `X-Identity-ID` header when sent.
- **Denied:**
  - Unauthenticated, expired/revoked session, revoked grant, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`** (`WorkspaceShell` redirects to `/sign-in?returnTo=...`).
  - Customer, restaurant (`owner`/`manager`/`kitchen`), platform (with or without MFA), or missing/mismatched `grant_id`: **`403 {"error": "forbidden"}`**.
  - Driver grant without an approved `Driver` row: **`403 {"error": "driver_not_approved"}`**.
  - Non-`GET` methods (`POST`, `PUT`, `PATCH`, `DELETE`): **`405 {"error": "method_not_allowed"}`**.
  - All responses carry **`Cache-Control: private, no-store`**.
- **Client role enforcement:** `/workspace/balance` checks `scope.role === "driver" && activeGrant.role === "driver"` before mounting `DriverBalance`. Restaurant workspace grants render `AccessDeniedState` with a link to `/workspace` and issue **zero** `GET /api/v1/delivery/balance` requests.
- **Identity/grant switch clearing:** `DriverBalance` is keyed by `${session.id}:${activeGrant.id}`, immediately aborts in-flight fetches on unmount/filter change/grant switch, clears previous shift values synchronously, and rejects any response whose `grant_id` (when present) differs from `activeGrant.id`.
- **MFA & CSRF:**
  - Driver grant does not require MFA; platform grants require MFA and are denied `403` on driver balance.
  - `GET /api/v1/delivery/balance` is a safe read-only `GET` (no CSRF mutation token required). Grant switching via `POST /api/v1/workspace/select` enforces Django CSRF checks for cookie sessions.
- **Flutter/native compatibility:** `GET /api/v1/delivery/balance` continues to accept native `Bearer` tokens and is completely unchanged.

## Reads, Filters, and Outputs

| Operation | Endpoint | Auth / Checks | Query Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| Read driver shift balances | `GET /api/v1/delivery/balance` | `core.endpoint(method="GET", access="driver")`, `core.require_scope(request, "driver")`, `Driver.objects.approved()` | `grant_id` (required, active driver grant), `start` (optional `YYYY-MM-DD`, UTC inclusive), `end` (optional `YYYY-MM-DD`, UTC exclusive, `start < end`, max 366 days), `currency` (optional `^[A-Z]{3}$`). Unknown or duplicate params rejected. | `{ driver_id, grant_id, timezone: "UTC", start, end, currency, shifts: [{ shift_date, currency, trips_count, delivery_earnings, earnings_pending_count, cash_collected, cash_remitted, cash_owed, shortage, disputed_amount, trips: [...] }], totals_by_currency: { [currency]: { ... } } }` — all money fields are exact 2-decimal strings (or `null` for `delivery_earnings` on a trip with `earnings_status: "pending_terms"`). | `400` (`invalid`), `401` (`unauthorized`), `403` (`forbidden`, `driver_not_approved`), `405` (`method_not_allowed`) |

- **Actions:** None. This view is strictly read-only; no mutations, redirects of writes, or replays occur.
- **Date boundary semantics:** `start` is inclusive at `00:00:00+00:00` UTC; `end` is exclusive at `00:00:00+00:00` UTC. When only `start` is supplied, the server queries `[start, start + 1 day)`.
- **Currency separation:** Shifts are grouped by `(shift_date, currency)` and sorted ascending. `totals_by_currency` holds independent exact decimal totals per currency; the UI never sums across currencies or performs floating-point arithmetic.
- **Empty shifts:** When no completed deliveries match the window/currency, the API returns `{ shifts: [], totals_by_currency: {} }` and the UI renders `EmptyState`.
- **Pending earnings:** Trips without approved terms return `delivery_earnings: null` and `earnings_status: "pending_terms"`, increment `earnings_pending_count`, render a `Pending` / `معلق` `StatusBadge`, and display a `NoticeBanner` count while preserving exact `cash_owed`.

## OpenAPI Gap Note

- `GET /api/v1/delivery/balance` is not currently defined in `docs/backend/openapi.yaml` or `src/lib/api.generated.d.ts`. Per ticket scope constraints (no shared schema or contract edits), this task reuses the existing `api` / same-origin proxy path without duplicating backend APIs or mutating shared OpenAPI files. Adding `/delivery/balance` to `docs/backend/openapi.yaml` and regenerating `src/lib/api.generated.d.ts` remains a coordinator follow-up so `openapi-fetch` types cover this endpoint.

## Incoming Links and Safe Deep-Link Preservation

- **Shell navigation:** Coordinator wires `/workspace/balance` in `src/components/dashboard/workspace-shell.tsx` for driver grants.
- **Existing entry points:** `/workspace` overview and `/account` (`Workspaces` → `Finance` → `DriverBalance`) remain functional.
- **Allowed GET params on `/workspace/balance`:** `start`, `end`, and `currency` only. Unknown, duplicate, or sensitive params (such as `grant_id`, `driver_id`, `email`, `token`) are ignored and never forwarded to the API; `grant_id` always comes from `activeGrant.id` in `useWorkspaceShell()`.
- **Auth deep link:** Unauthenticated navigation to `/workspace/balance?start=2026-12-19&end=2026-12-21&currency=ILS` passes through `resolveDashboardReturnTo` inside `WorkspaceShell` and preserves only safe query parameters across sign-in.
- **No write redirects or replays:** Read-only route; never redirects or replays `POST`/`PUT`/`PATCH`/`DELETE`.

## Rollout Fallback Verification

- `/workspace/balance` is additive and does not alter or redirect `/account` or any legacy console endpoint.
- If a driver navigates to `/account`, the existing embedded `DriverBalance` component continues to work identically.
- No feature flag or database migration is required; rollback is simply removing the route/nav link.

## Acceptance Tests

- **Django PostgreSQL suite:**
  - Existing: `backend/apps/finance/tests/test_96.py` (`driver_balance` mixed COD/prepaid, separate earnings & cash owed, other driver isolation, 401/403/400 validation, `pending_terms`, disputes/handovers).
  - New: `backend/apps/finance/tests/test_workspace_balance.py` (exact UTC midnight start-inclusive/end-exclusive boundaries, multi-day multi-currency separate exact decimals, empty shift window, browser cookie session + `X-Identity-ID` mismatch `401`, grant switch revoking old `grant_id` access, unapproved driver `403`, platform MFA/role denials, `enforce_csrf_checks=True` on `GET` balance & `POST /api/v1/workspace/select`, `405` non-GET, `Cache-Control: private, no-store`, native `Bearer` compatibility).
- **Playwright E2E suite:**
  - Existing: `e2e/dashboard-design-system.spec.ts` (`DriverBalance` embedded in `/en/account`).
  - New: `e2e/identity-workspace-balance.spec.ts` (driver journey via `/workspace` and `/account`, UTC date range & currency filtering, empty shifts, separate currencies with exact decimals, pending earnings, restricted restaurant role denied with zero balance fetches, grant switch clearing prior values & aborting stale in-flight fetch, invalid filter handling, retry after `503`, reload preserving safe GET params & stripping sensitive params, bounded single fetch without duplicates, AR/EN + light/dark + 390/768/1440 zero horizontal overflow, keyboard focus & touch targets).
