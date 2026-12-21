# Migration Parity Checklist — Ticket #156 (Reconcile Cash Handovers and Discrepancies)

Parent epic: **#121**
Rollout group: **`finance_reconcile`** (`DASHBOARD_ROLLOUT_GROUPS=finance_reconcile`, default **`off`**)
Legacy HTML retained until cutover **#163**.

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Reuse |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform header, RTL/LTR/theme chrome, capability-gated navigation | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` |
| `backend/apps/finance/templates/finance/handovers.html` | UTC date/currency/driver/order-reference filter form, totals-by-currency table, COD deliveries table with inline handover history, record-handover form, dispute list, open-dispute form, resolve-dispute form, finance-gated order/payment/ledger links, pagination, JSON export link | `/admin/finance/reconcile/handovers` (`src/app/(dashboard)/admin/finance/reconcile/handovers/page.tsx`, `handovers.tsx`, `handovers.module.css`) |
| `backend/apps/finance/handovers.py` (`handovers_console`) | Browser-only MFA-verified `cashier` guard, query validation, `DeliveryProof` COD listing, per-currency totals, pagination, POST dispatch for `record_handover`, `open_dispute`, `resolve_dispute` | `GET /api/v1/staff/handovers`, `POST /api/v1/staff/handovers/records`, `POST /api/v1/staff/handovers/disputes`, `POST /api/v1/staff/handovers/disputes/resolve` (`backend/apps/finance/handovers_api.py`) **reusing `console_denial(request, "cashier")`, `_parse_console_filters`, `_serialize_console_order`, `_strip_console_order`, `_record_handover`, `_open_dispute`, `_resolve_dispute`, and `_money` directly without modifying legacy HTML or finance core** |
| `backend/apps/finance/handovers_models.py` (`CashHandover`, `CashDispute`) | Immutable remittance rows (`unique reference`, positive amount, currency regex, non-empty evidence) and single-transition disputes (`open` -> `resolved` with `resolution_reason`, `resolution_evidence`, `revision`) | Unchanged; zero database migrations or schema changes |
| `backend/apps/finance/ledger.py` (`OrderClearance`, `order_links`, `payout_eligibility`) | Clearance sync (`cash_verified`, `disputed`), payout eligibility hold reasons, and finance cross-links | Reused unchanged through `handovers.py` helpers |
| `GET /api/v1/delivery/balance` (`driver_balance`) | Driver shift earnings vs COD cash owed/shortage/disputed balances | Unchanged (migrated in `#141`) |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, and `cashier=True` (`console_denial(request, "cashier")`).
- **Denied:**
  - Unauthenticated, expired/revoked session, revoked grant, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - Customer, restaurant owner/manager/kitchen, driver, unverified MFA platform session, `finance`-only (without `cashier`), `can_manage`-only, `operations`-only, `support`-only, `provider_reconcile`-only, or native `Bearer` session: **`403 {"error": "forbidden"}`**.
  - Missing or mismatched `grant_id` on `POST`: **`403 {"error": "forbidden"}`** (via `core.require_scope(request, "cashier")`).
  - Missing or invalid `X-CSRFToken` on browser `POST`: **`403`** (enforced by Django CSRF protection).
  - All JSON responses carry **`Cache-Control: private, no-store`**.
  - `handovers-agent@example.test`: verified user, active `platform` grant with `cashier=True` (`finance=False`, `can_manage=False`, `operations=False`, `support=False`), password `BB02_PASSWORD`.
  - `handovers-restricted@example.test`: verified user, active `platform` grant with `cashier=False` (`finance=True`, `can_manage=False`, `operations=False`, `support=False`), password `BB02_PASSWORD`.
- **Finance cross-links gating:** Order/payment/ledger links are rendered in the UI only when `activeGrant.finance` is `true` (exact parity with `{% if grant.finance %}` in `finance/handovers.html`).
- **Flutter/native compatibility:** Existing `/api/v1/delivery/balance`, `/auth/*`, and native APIs are untouched. Native `Bearer` requests to `/api/v1/staff/handovers*` are rejected with `403`.

## Reads, Actions, Filters, and Outputs

| Operation | Endpoint | Auth / CSRF | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| List COD handovers & totals | `GET /api/v1/staff/handovers` | `console_denial("cashier")` | Query: `start` (`YYYY-MM-DD`), `end` (`YYYY-MM-DD`, exclusive, max 366d span), `currency` (`^[A-Z]{3}$`), `driver_id` (positive int), `reference` (`<=24` chars, uppercased), `page` (`1..10000`, default `1`), `page_size` (`1..50`, default `25`). Rejects unknown, duplicate, null-byte, or `format` params | `{ filters, orders: StaffHandoverOrder[], totals_by_currency: Record<string, StaffHandoverCurrencyTotals>, page, page_size, total_count, total_pages, has_next, has_previous }`. Totals computed across all matching COD deliveries per currency using exact 2-decimal strings | `400` (`invalid`), `401`, `403`, `405` |
| Record cash handover | `POST /api/v1/staff/handovers/records` | `console_denial("cashier")` + `require_scope("cashier")` + `X-CSRFToken` + `X-Identity-ID` | JSON: `{ grant_id, order_id?, order_reference?, handover_reference, amount, received_at, evidence, currency?, notes? }` (`received_at` timezone-aware ISO 8601; `amount` positive `^\d{1,10}(?:\.\d{1,2})?$`; `evidence` required `1..255`) | `201` (`replayed: false`) or `200` (`replayed: true` on exact replay): `{ handover, order, replayed }` | `400` (`invalid`), `401`, `403`, `404` (`order_not_found`), `405`, `409` (`not_cod_order`, `not_delivered`, `currency_mismatch`, `handover_conflict`, `exceeds_cash_collected`) |
| Open cash dispute | `POST /api/v1/staff/handovers/disputes` | `console_denial("cashier")` + `require_scope("cashier")` + `X-CSRFToken` + `X-Identity-ID` | JSON: `{ grant_id, order_id?, order_reference?, dispute_reference, amount, reason, evidence, currency? }` (`reason` required `1..500`; `evidence` required `1..255`) | `201` (`replayed: false`) or `200` (`replayed: true` on exact replay): `{ dispute, order, replayed }` | `400` (`invalid`), `401`, `403`, `404` (`order_not_found`), `405`, `409` (`not_cod_order`, `not_delivered`, `currency_mismatch`, `dispute_conflict`, `exceeds_cash_collected`) |
| Resolve cash dispute | `POST /api/v1/staff/handovers/disputes/resolve` | `console_denial("cashier")` + `require_scope("cashier")` + `X-CSRFToken` + `X-Identity-ID` | JSON: `{ grant_id, dispute_id, revision, resolution: "upheld_owed" \| "cleared", reason, evidence }` (`reason` required `1..500`; `evidence` required `1..255`; `revision >= 1`) | `200`: `{ dispute, order, replayed }` (`replayed: true` on exact replay of already-resolved dispute) | `400` (`invalid`), `401`, `403`, `404` (`dispute_not_found`), `405`, `409` (`not_cod_order`, `not_delivered`, `dispute_conflict`, `stale_revision`, `shortage_open`) |

## Actions, Side Effects, and Never-Replay Rules

- **Matching & mismatched handovers:** Exact match (`remitted == cash_collected`, no open dispute) marks `handover_status="verified"` and `clearance.cash_verified=True`. Partial remittance (`0 < remitted < cash_collected`) marks `handover_status="short"` and surfaces exact `shortage` and `cash_owed` while leaving `driver_earnings` intact. Over-remittance returns `409 exceeds_cash_collected`.
- **Discrepancy resolution:** Opening a dispute holds `payout_eligible=False` (`hold_reason="disputed"`) and `clearance.cash_verified=False` even after remaining cash is remitted. Resolving as `cleared` requires `remitted == cash_collected` (otherwise `409 shortage_open`). Resolving as `upheld_owed` clears the dispute hold while keeping shortage visible and `cash_verified=False`.
- **Exact duplicate prevention:** `CashHandover.reference` and `CashDispute.reference` are unique. Exact payload replay returns `200 replayed: true` without creating duplicate rows or ledger side effects; conflicting payload reuse returns `409 handover_conflict` / `409 dispute_conflict`. Dispute resolution locks `Order` and `CashDispute` and enforces optimistic `revision` (`409 stale_revision` on concurrent modification).
- **UI confirmation & uncertain writes:** Recording a handover, opening a dispute, and resolving a dispute require explicit `ConfirmDialog` confirmation before POST and lock buttons while in flight to prevent double submission. On `409`, `ConflictBanner` prompts explicit refresh before retrying. On network error / timeout / `5xx`, the UI **never auto-retries** and warns the cashier to refresh and recheck history/balances before retrying.
- **Legacy POST safety:** Legacy `POST /api/v1/staff/console/handovers` is **never redirected or replayed** during rollout.

## Incoming Links and Safe GET Context

- `/admin` overview card and sidebar link (`handovers` section in `backend/apps/accounts/overview.py`) already use rollout group `finance_reconcile`, `href: "/admin/finance/reconcile/handovers"`, `legacy_href: "/api/v1/staff/console/handovers"`.
  - Mount `path("api/v1/", include("apps.finance.handovers_api"))` in `backend/config/urls.py` (or `backend/apps/finance/urls.py`).
  - Add `/api/v1/staff/console/handovers` -> `/admin/finance/reconcile/handovers` to `allowedConsoleRedirect` in `src/app/api/v1/[...path]/route.ts` (allowing only safe `start`, `end`, `currency`, `driver_id`, `reference`, `page`).
  - Add `maybe_redirect_console(request, "finance_reconcile", "/admin/finance/reconcile/handovers", allowed_params=("start", "end", "currency", "driver_id", "reference", "page"))` in `backend/apps/finance/handovers.py` on `GET` only (after `console_denial`, preserving `?format=json`, `?legacy=1`, and `POST` non-redirect behavior).
- `/admin/finance/reconcile/handovers` preserves safe `start`, `end`, `currency`, `driver_id`, `reference`, `page`, and `page_size` across deep links, reloads, pagination, and `/sign-in?returnTo=...` redirects.
- Provides a direct fallback link back to the legacy console (`/api/v1/staff/console/handovers?legacy=1&...`).

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console/handovers` renders legacy HTML (`200 text/html`), `/admin` links to `/api/v1/staff/console/handovers`, and `/admin/finance/reconcile/handovers` works directly when authorized.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=finance_reconcile`): safe `GET`/`HEAD` HTML requests to `/api/v1/staff/console/handovers` issue `302` (`Cache-Control: private, no-store`, `Vary: Accept, Cookie`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`) to `/admin/finance/reconcile/handovers` preserving only safe filter params; `?format=json`, `Accept: application/json`, `?legacy=1`, and `POST` never redirect.
- Revert by removing `finance_reconcile` from `DASHBOARD_ROLLOUT_GROUPS` (no DB rollback; both views share `CashHandover`, `CashDispute`, and `OrderClearance`).

## Missing Parity / Integration Notes

- Legacy `handovers.html` has an inline `JSON` link (`/api/v1/staff/console/handovers?format=json&...`); the Next.js view links directly to `/api/v1/staff/handovers?...` for JSON inspection (same-origin, authenticated) and `/api/v1/staff/console/handovers?legacy=1&...` for legacy HTML fallback.
- Finance cross-links (`order_timeline`, `payment_timeline`, `ledger_order`) still target legacy `/api/v1/staff/console/finance-history` and `/api/v1/staff/console/ledger` until those screens migrate under `#121`.
- `backend/scripts/legacy_html_allowlist.json` and `backend/django_html_legacy_exceptions.yaml` remain unchanged until `#163` removes legacy templates.

## Acceptance Tests

- Django + PostgreSQL + OpenAPI contract suite: `backend/apps/finance/tests/test_handovers_contract.py`.
- Playwright E2E suite: `e2e/identity-handovers.spec.ts` (fixtures `handovers-agent@example.test`, `handovers-restricted@example.test`).
- Existing regression suite: `backend/apps/finance/tests/test_96.py`.
