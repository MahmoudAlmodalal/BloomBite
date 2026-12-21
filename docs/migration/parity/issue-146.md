# Migration Parity Checklist — Ticket #146 (Electronic Refunds Console)

Parent epic: **#121**
Rollout group: **`payments_ops`** (`DASHBOARD_ROLLOUT_GROUPS=payments_ops`, default **`off`**)
Legacy HTML retained until cutover **#163**.
Scope boundary: **Inspect prior electronic refunds, inspect order refund eligibility / ledger / customer-visible confirmation, and issue or retry approved electronic refund claims.** Cash reimbursements (**#147**), payment reconciliation (**#145**), and support refund request/review queues (**#150**, **#151**) remain outside this ticket.

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Reuse |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform header, RTL/LTR/theme chrome, capability-gated navigation | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` (`refunds` section already registered in `backend/apps/accounts/overview.py`) |
| `backend/apps/orders/templates/orders/refunds.html` | Single-page finance form (`reference`, `claim`, `amount`, `reason`, `evidence`) and chronological refund list (`-updated_at`) showing reference, amount + currency, status, claim, actor email / System, reason, evidence, refund UUID, timestamps | `/admin/refunds` (`src/app/(dashboard)/admin/refunds/page.tsx` + `refunds-console.tsx`) calling `GET /api/v1/staff/refunds`, `GET /api/v1/staff/refunds/order`, and `POST /api/v1/staff/refunds/issue` through the same-origin `/api/v1` proxy using the generated `openapi-fetch` client |
| `backend/apps/orders/templates/orders/refund_lines.html` | Optional `line_allocations` JSON input for partial promotion refunds (`index`, `amount`, `"fee"` for delivery) | Inline field in the refund form plus read-only per-line breakdown table (gross, discount, net paid, reserved, remaining, `"fee"`) populated from `GET /api/v1/staff/refunds/order` when `has_promotion` is true |
| `backend/apps/orders/refund_console.py` (`refund_console`) | Browser-only HTML endpoint at `/api/v1/staff/console/refunds`, guarded by `console_denial(request, "finance")`, `valid_payment_form`, `parse_cash`, `parse_line_allocations`, and `issue_refund` | Retained untouched for fallback until **#163**; new JSON endpoints live in `backend/apps/orders/refunds_api.py` and reuse the exact same policy and services (`console_denial`, `valid_payment_form`, `parse_cash`, `parse_line_allocations`, `line_breakdown`, `reserved_line_amounts`, `issue_refund`, `net_amount`, `electronic_returns`, `_remaining`, `_sum`) |
| `backend/apps/orders/refund_urls.py` | Mounts `staff/console/refunds` | Retained untouched; coordinator mounts `apps.orders.refunds_api` under `/api/v1/` |
| `backend/apps/orders/refunds.py` & `refund_models.py` | Row-locked `Order` serialization, `Refund` model (`positive_refund` constraint, unique `claim`), `auto_reverse`, `issue_refund`, `_retry`, `net_amount`, `electronic_returns`, `_remaining` | Reused unchanged — zero schema, accounting, or payment-rule changes |
| `backend/apps/finance/adjustments.py` & `backend/apps/finance/ledger.py` | `record_electronic_refund` hook posts balanced `LedgerEntry` rows with deterministic reference `order:{order.pk}:refund:{refund.pk}` and clears `provider_verified` | Reused unchanged; `GET /staff/refunds/order` reads `LedgerEntry` rows read-only for verification |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, **`grant.finance=True`**, and optional matching `X-Identity-ID`.
  - For `POST /api/v1/staff/refunds/issue`: additionally requires matching `grant_id` in the JSON body (`core.require_scope`) and valid `X-CSRFToken` (`csrf_protect` via `core.endpoint`).
- **Denied:**
  - Unauthenticated, expired/revoked session, revoked grant, closed/unverified user, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - Customer, restaurant, driver, unverified MFA platform session, `can_manage`-only, `operations`-only, `support`-only, native `Bearer` session, or missing/mismatched `grant_id` on POST: **`403 {"error": "forbidden"}`** (note: `can_manage`, `operations`, and `support` do **not** imply `finance`).
  - Missing or invalid CSRF token on cookie-session POST: **`403`** from Django CSRF protection.
  - Unsupported HTTP methods: **`405 {"error": "method_not_allowed"}`**.
  - All JSON responses carry **`Cache-Control: private, no-store`**.
- **Privacy & customer confirmation boundary:**
  - Customer order receipt (`GET /api/v1/account/orders/{order_id}`) continues to expose only `electronic_returns(order)` (`kind`, `status`, `amount`, `currency`, `created_at`) — never `claim`, `reason`, `evidence`, `actor_email`, or `provider_status`.
  - `GET /staff/refunds/order` echoes `electronic_returns(order)` as `customer_returns` so finance specialists can verify the exact customer-visible confirmation alongside ledger entries and provider net capture.
- **Flutter / native compatibility:** Existing customer, restaurant, driver, and native APIs are untouched. Native `Bearer` tokens are rejected `403` on all three browser-only `/staff/refunds*` endpoints.

## Reads, Actions, Filters, and Outputs

| Operation | Endpoint | Auth / Checks | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| List refunds | `GET /staff/refunds` | `console_denial(request, "finance")` | Query: `q` (max 64, matches order reference or claim or refund UUID), `reference` (exact order reference, max 24), `status` (`""`/`completed`/`pending`/`failed`), `currency` (`^[A-Z]{3}$`), `sort` (`updated_desc` default / `updated_asc` / `created_desc` / `created_asc`), `page` (1..10000), `page_size` (1..50, default 25) | `StaffRefundListResponse`: bounded `items`, `page`, `page_size`, `total_count`, `total_pages`, `has_next`, `has_previous`, `filters`, `currencies`, `summary` (`completed`/`pending`/`failed`), `links` | `400` (`invalid_query`), `401`, `403`, `405` |
| Inspect order refund eligibility, ledger & returns | `GET /staff/refunds/order` | `console_denial(request, "finance")` | Query: exactly one of `reference` (max 24, case-insensitive normalized to uppercase) or `order_id` (UUID) | `StaffRefundOrderDetail`: order summary, `eligible`, `ineligible_reason`, `attempt` (with `net_captured`), `captured_amount`, `completed_refunded_amount`, `reserved_refunded_amount`, `remaining_refundable`, `has_unresolved_refund`, `refunds`, `customer_returns`, `ledger_entries`, `ledger_totals`, `promotion_lines`, `links` | `400` (`invalid_query`), `401`, `403`, `404` (`order_not_found`), `405` |
| Issue or retry approved refund | `POST /staff/refunds/issue` | `console_denial(request, "finance")` + `csrf_protect` + `transaction.atomic()` + `Order.select_for_update()` | JSON (`additionalProperties: false`): `grant_id` (int or numeric string), `reference` (1..24), `claim` (1..64, must not start with `auto:`), `amount` (1..11, positive `^[0-9]{1,8}(?:\.[0-9]{1,2})?$`), `reason` (1..500), `evidence` (1..500), optional `line_allocations` (JSON string up to 2000 chars or `null`) | `StaffRefundIssueResponse`: `refund`, `replayed`, `previous_status`, `order_payment_status`, `currency`, `remaining_refundable`, `net_captured`, `customer_returns`, `ledger_entries` (`200`) | `400` (`invalid`, `invalid_payload`, `invalid_line_allocations`), `401`, `403` (`forbidden`, CSRF), `405`, `409` (`conflict`, `excess_amount`, `excess_line_refund`, `line_allocation_mismatch`) |

### Refund Policy & Integrity Rules (Unchanged from Legacy)

- Every write acquires `select_for_update()` on the `Order` row inside `transaction.atomic()`; `IntegrityError` and PostgreSQL serialization/deadlock `OperationalError` (`40001`, `40P01`) return `409 {"error": "conflict"}`.
- Only non-COD orders with a paid attempt (`status="paid"`, `provider_status="paid"`) where `attempt.amount == order.total` and `attempt.currency == order.currency` are eligible.
- `_remaining(attempt)` subtracts **all** prior `Refund` rows (`completed`, `pending`, and `failed`) so open or failed claims reserve balance and cannot be overdrawn by a second claim.
- `net_amount(attempt)` subtracts all refunds with `provider_status="completed"` (including `pending` timeout refunds whose processor acknowledgment was lost).
- Idempotent claim retry: matching `claim`, `attempt`, `actor`, `amount`, `reason`, `evidence`, and `line_allocations` replays cleanly (`200`):
  - `pending` → resolves to `provider_status` (`completed`), updates `order.payment_status`, marks `PaymentEvent.needs_review=False`, posts `LedgerEntry` once with reference `order:{order.pk}:refund:{refund.pk}`.
  - `failed` → retries `_send` once.
  - `completed` → no-op replay (`replayed: true`, `previous_status: "completed"`).
- Mismatched retry with the same `claim` returns `409 {"error": "conflict"}`.
- Excessive amount (`amount > _remaining(attempt)`) returns `409 {"error": "excess_amount"}`.
- Uncertain write outcomes (network error, abort timeout, or `5xx`): the UI **never auto-replays**; it locks submission, instructs the specialist to recheck, and calls `GET /staff/refunds/order` + `GET /staff/refunds` before permitting a retry with the original claim ID and details.
- Partial promotion refunds require `line_allocations` JSON validated by `parse_line_allocations` (`400 invalid_line_allocations`, `409 excess_line_refund`, `409 line_allocation_mismatch`).

## Incoming Links and Safe Deep-Link Preservation

- `/admin` overview card and sidebar link (`refunds` section in `backend/apps/accounts/overview.py`, group `payments_ops`) resolve to `/admin/refunds` when enabled, else `/api/v1/staff/console/refunds`.
- Legacy outgoing link in `backend/apps/support/templates/support/finance_review.html` points to `/api/v1/staff/console/refunds`.
- Safe GET query params on `/admin/refunds`: `q`, `reference`, `status`, `currency`, `sort`, `page`, `page_size`.
- Sensitive/unknown params (`email`, `phone`, `token`, `grant_id`, `csrfmiddlewaretoken`, `password`, `secret`, `otp`, `totp`, `code`, `authorization`, `cookie`, `session`, `bb_session`, `next`, `redirect`, `return_to`) are scrubbed on client mount without issuing duplicate fetches.
  - `GET`/`HEAD` on `/api/v1/staff/console/refunds` → `/admin/refunds` (allowlist: `reference`).
  - `POST` requests to `/api/v1/staff/console/refunds` are **never** redirected or replayed.
  - `?legacy=1`, `?format=json`, `?format=csv`, and `Accept: application/json` bypass redirects.
- Outgoing links on `/admin/refunds` use full-page `<a href="...">` (no RSC prefetch) for legacy routes:
  - Legacy fallback: `/api/v1/staff/console/refunds?legacy=1`
  - Ledger: `/api/v1/staff/console/ledger` (and `?reference=<ref>` on order detail)
  - Finance history: `/api/v1/staff/console/finance-history?order=<order_id>#payments`
  - Adjustments: `/api/v1/staff/console/adjustments?reference=<ref>`
  - Support refund review queue: `/api/v1/staff/console/finance-refunds`
  - Cash reimbursements: `/api/v1/staff/console/cash-reimbursements`
  - Migrated order search/timeline: `/admin/orders?q=<ref>` (or `?order_id=<uuid>`)

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console/refunds` serves legacy HTML (`200 text/html`), `/admin` links to legacy console, and `/admin/refunds` remains directly usable when authorized.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=payments_ops`): `GET`/`HEAD` HTML navigations redirect `302` with `Cache-Control: private, no-store`, `Vary: Accept, Cookie`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`; `POST` continues to hit `refund_console` directly.
- Revert by removing `payments_ops` from `DASHBOARD_ROLLOUT_GROUPS` (zero schema changes or data rollback required; both consoles operate on the same PostgreSQL tables).

## Acceptance Tests

- Django PostgreSQL + OpenAPI contract suite: `backend/apps/orders/tests/test_refunds_contract.py` (imports `SPEC` from `apps.catalog.tests.api.helpers`).
- Playwright identity + responsive/RTL/dark/focus/touch + visual regression suite: `e2e/identity-refunds.spec.ts`.
