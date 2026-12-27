# Migration Parity Checklist — Ticket #155 (Review and Approve Financial Adjustments)

Parent epic: **#121**
Rollout group: **`finance_core`** (`DASHBOARD_ROLLOUT_GROUPS=finance_core`, default **`off`**)
Legacy HTML retained until cutover **#163**.

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Reuse |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform header, RTL/LTR/theme chrome, capability-gated navigation | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` |
| `backend/apps/finance/templates/finance/adjustments.html` | Filter form (`start`, `end`, `currency`, `reference`, `kind`), post staff adjustment form (balanced double-entry fields + reason + evidence), totals & channel breakdown by currency, held exceptions table, posted refunds & adjustments table with actor history and payout eligibility, order balances table, pre-delivery reversals table, pagination | `/admin/finance/adjustments` (`src/app/(dashboard)/admin/finance/adjustments/page.tsx`, `adjustments-console.tsx`, `adjustments-console.module.css`) |
| `backend/apps/finance/adjustments.py` (`adjustments_console`) | Browser-only MFA-verified `finance` guard (`console_denial`), UTC window & UUID filter parsing, paginated `LedgerEntry(kind__in=("refund","adjustment"))` query, totals/breakdown by currency, order balances, unresolved refund exceptions, pre-delivery reversals, atomic balanced adjustment creation | `GET`/`POST /api/v1/staff/adjustments` (`backend/apps/finance/adjustments_api.py`) **reusing `console_denial(request, "finance")`, `_parse_filters`, `_submit_adjustment`, `_totals_and_breakdown`, `_exceptions_and_pre_delivery`, `_entry_payload`, `_balances_for_orders`, `_unresolved_order_ids`, and `unresolved_refund` directly without editing `adjustments.py` or legacy HTML** |
| `backend/apps/finance/ledger.py` (`LedgerEntry`, `OrderClearance`, `order_links`, `payout_eligibility`, `serialize_entry`) | Immutable balanced ledger entries, clearance state (never mutated by staff adjustments), payout eligibility check, linked console URLs | Unchanged; reused via `adjustments.py` |
| `backend/apps/accounts/overview.py` | Declares `adjustments` section under `finance_core` with `href: "/admin/finance/adjustments"` and `legacy_href: "/api/v1/staff/console/adjustments"` | Already wired |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, and `finance=True` (`console_denial(request, "finance")`).
- **Denied:**
  - Unauthenticated, expired/revoked session, revoked grant, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - Customer, restaurant owner/manager/kitchen, driver, unverified MFA platform session, `can_manage`-only, `operations`-only, `support`-only, `cashier`-only, `provider_reconcile`-only, or native `Bearer` session: **`403 {"error": "forbidden"}`**.
  - Missing or mismatched `grant_id` on `POST`: **`403 {"error": "forbidden"}`** (via `core.require_scope(request, "finance")` locking session and grant inside the transaction).
  - Missing or invalid `X-CSRFToken` on browser `POST`: **`403`** (enforced by Django CSRF protection).
  - All JSON responses carry **`Cache-Control: private, no-store`**.
  - `adjustments-agent@example.test`: verified user, active `platform` grant with `finance=True` (other optional flags `False`), password `BB02_PASSWORD`. MFA enrolled and verified during the Playwright sign-in flow.
  - `adjustments-restricted@example.test`: verified user, active `platform` grant with `finance=False` (e.g. `operations=True`, `can_manage=False`, `support=False`), password `BB02_PASSWORD`.
- **Flutter/native compatibility:** Existing native APIs, `/auth/*`, `/api/v1/account/*`, `/api/v1/workspace/*`, and `/api/v1/delivery/*` are untouched. Native `Bearer` requests to `/api/v1/staff/adjustments` are rejected with `403`.

## Reads, Actions, Filters, and Outputs

| Operation | Endpoint | Auth / CSRF | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| Adjustments, totals, balances & exceptions read | `GET /api/v1/staff/adjustments` | `console_denial("finance")` | Query: `start` (UTC ISO date/datetime, inclusive), `end` (UTC ISO date/datetime, exclusive, `> start`), `currency` (`^[A-Z]{3}$`), `reference` (max 24, uppercased), `order_id` (UUID), `restaurant_id` (UUID), `kind` (`refund \| adjustment`), `page` (`1..10000`, default `1`), `page_size` (`1..50`, default `25`); rejects unknown or duplicate params | `{ filters, entries, totals_by_currency, breakdown_by_currency, balances_by_order, exceptions, pre_delivery_reversals, page, page_size, total_count, total_pages, has_next, has_previous }`; each entry carries `actor_email`, `reason`, `evidence`, `original_reference`, `prior_period_correction`, `channel`, `payout_eligible`, `hold_reason`, `clearance`, `links`, and `history[]` | `400` (`invalid`), `401` (`unauthorized`), `403` (`forbidden`), `405` (`method_not_allowed`) |
| Post balanced staff adjustment | `POST /api/v1/staff/adjustments` | `console_denial("finance")` + `require_scope("finance")` + `X-CSRFToken` + `X-Identity-ID` | JSON: `{ grant_id, reference, adjustment_ref, original_id?, cash, processor, restaurant, platform, driver_amount, commission, reason, evidence }` | `201 { adjustment, duplicate: false }` for new balanced entry; `200 { adjustment, duplicate: true }` for exact idempotent retry of same `adjustment_ref`, order, original, actor, amounts, reason, and evidence; records `audit` event `finance_adjustment` and leaves `OrderClearance` untouched | `400` (`invalid`, `invalid_amount`, `unbalanced`), `401` (`unauthorized`), `403` (`forbidden`), `404` (`order_not_found`), `405` (`method_not_allowed`), `409` (`duplicate_adjustment`, `original_missing`, `excess_refund`, `unverified_collection`, `conflict`) |

## Actions, Side Effects, and Never-Replay Rules

- **Balance invariant:** `cash + processor == restaurant + platform + driver_amount`, non-zero, signed 2-decimal amounts (`^-?[0-9]{1,8}(?:\.[0-9]{1,2})?$`). `commission` is a memo breakdown included inside `platform`.
- **Single accounting effect under retries and concurrency:**
  - `Order.objects.select_for_update(of=("self",))` serializes concurrent posts on the same order.
  - `LedgerEntry.reference` is unique (`adj:<adjustment_ref>`); identical retries return `200 { duplicate: true }` without creating a second row, while tampered/stale retries with the same `adjustment_ref` return `409 duplicate_adjustment`.
  - `Order.objects.filter(pk=order.pk).update(updated_at=F("updated_at"))` invalidates concurrent settlement snapshots under PostgreSQL `REPEATABLE READ`.
  - `IntegrityError` and PostgreSQL serialization/deadlock errors (`40001`, `40P01`) return `409 conflict`.
  - Excess cash/processor reversals return `409 excess_refund`; fabricated collections return `409 unverified_collection`.
- **Clearance untouched:** Staff adjustments never alter `OrderClearance` (`cash_verified`, `provider_verified`, `disputed`).
- **UI safety:**
  - Submitting an adjustment requires explicit `ConfirmDialog` confirmation showing order reference, adjustment ref, and signed deltas.
  - `409` conflicts render `ConflictBanner` prompting a refresh to inspect current ledger entries and balances before acting again.
  - Uncertain writes (network errors, timeouts, 5xx) never auto-retry; UI warns the reviewer to recheck the posted ledger entries and order balances before retrying.
  - Legacy `POST /api/v1/staff/console/adjustments` is **never redirected or replayed** during rollout.

## Incoming Links and Safe GET Context

- `/admin` overview card and sidebar link (`adjustments` section in `backend/apps/accounts/overview.py`) already use rollout group `finance_core`, `href: "/admin/finance/adjustments"`, `legacy_href: "/api/v1/staff/console/adjustments"`.
- Cross-links from `entries`, `exceptions`, `pre_delivery_reversals`, and `balances_by_order` (`links`):
  - `order_timeline`: `/api/v1/staff/console/finance-history?order=<uuid>#order` (migrates in #153/#154; linked as-is until then).
  - `payment_timeline`: `/api/v1/staff/console/finance-history?order=<uuid>#payments` (migrates in #153/#154; linked as-is until then).
  - `ledger_order`: `/api/v1/staff/console/ledger?reference=<REF>` (migrates in #153; linked as-is until then).
  - `adjustments_order`: `/api/v1/staff/console/adjustments?reference=<REF>` (in the Next.js UI, clicking an order balance filter updates `/admin/finance/adjustments?reference=<REF>` directly).
- Safe GET query parameters preserved on `/admin/finance/adjustments` deep links, reloads, and `/sign-in?returnTo=...` redirects: `start`, `end`, `currency`, `reference`, `order_id`, `restaurant_id`, `kind`, `page`, `page_size`. Unknown/invalid parameters are rejected cleanly with an inline message and never forwarded.
- Provides safe navigation link back to legacy console (`/api/v1/staff/console/adjustments`).

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console/adjustments` renders legacy HTML (`200 text/html`), `/admin` links to `/api/v1/staff/console/adjustments`, and `/admin/finance/adjustments` works directly when authorized.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=finance_core`): safe `GET`/`HEAD` HTML requests to `/api/v1/staff/console/adjustments` issue `302` (`Cache-Control: private, no-store`, `Vary: Accept, Cookie`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`) to `/admin/finance/adjustments` preserving only allowlisted query params; `?format=json`, `Accept: application/json`, `?legacy=1`, and `POST` never redirect.
- Revert by removing `finance_core` from `DASHBOARD_ROLLOUT_GROUPS` (no DB rollback; both views share `LedgerEntry`, `OrderClearance`, `Refund`, `CashReimbursement`, and `AuditEvent`).

## Posting policy and audit history

- A finance operator reviews and confirms the balanced adjustment before posting. Confirmation posts an immutable ledger entry directly. Keep the adjustment reference stable on retries and check the audit history before retrying an uncertain response. A second reviewer is not required for manual adjustments. Settlement approval and payout reconciliation keep their separate roles.
- `actor_email` is retained in entry/history JSON payloads for accountability parity with `adjustments.py` and #155's actor history verification requirement.
- Use the order timeline, payment timeline and ledger links available to the active grant. Verify these links before retiring the legacy console.

## Acceptance Tests

- `e2e/identity-dashboard-actions.spec.ts` confirms a balanced correction and checks the posted reason after reload. `test_adjustments_contract.py` verifies authorization, exact amounts, actor history, conflicting references and concurrent retries.

- Django + PostgreSQL + OpenAPI contract suite: `backend/apps/finance/tests/test_adjustments_contract.py`.
- Playwright E2E suite: `e2e/identity-adjustments.spec.ts`.
- Existing regression suite: `backend/apps/finance/tests/test_95.py`.
