# Migration Parity Checklist — Ticket #147 (Cash Reimbursements)

Parent epic: **#121**
Rollout group: **`payments_ops`** (`DASHBOARD_ROLLOUT_GROUPS=payments_ops`, default **`off`**)
Legacy HTML retained until cutover **#163**.
Scope boundary: **Cash reimbursement eligibility check, claim approval, transition verification (`complete`, `fail`, `retry`), actor history, and safe outgoing links only.** No new accounting rules, no payment rules, no database migrations, and no edits to legacy templates or shared modules.

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Reuse |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform header, RTL/LTR/theme chrome, capability-gated navigation | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` |
| `backend/apps/orders/templates/orders/cash_reimbursements.html` | Paginated (25/page) reimbursement history with approve form (`reference`, `claim`, `amount`, optional `line_allocations`, `reason`, `evidence`) and per-claim transition forms (`complete`, `fail`, `retry` with `revision` and `evidence`) | `/admin/cash-reimbursements` (`src/app/(dashboard)/admin/cash-reimbursements/page.tsx`, `cash-reimbursements.tsx`, `cash-reimbursements.module.css`) calling `/api/v1/staff/cash-reimbursements*` via generated `openapi-fetch` client |
| `backend/apps/orders/templates/orders/refund_lines.html` | Optional JSON input for affected lines on partial promotion refunds | Inline bilingual `line_allocations` input shown inside the approve panel, paired with read-only promotion line caps from `GET /api/v1/staff/cash-reimbursements/eligibility` |
| `backend/apps/orders/cash.py` (`cash_console`, `submit_cash_action`, `cash_returns`) | Browser-only HTML endpoint guarded by `console_denial(request, "finance")`, reusing `parse_cash`, `parse_line_allocations`, and `record_cash_reimbursement` | Retained untouched as fallback until **#163**; new JSON endpoints live in `backend/apps/orders/cash_reimbursements_api.py` and directly reuse `console_denial` and `submit_cash_action` |
| `backend/apps/orders/cash_urls.py` | Mounts `staff/console/cash-reimbursements` | Retained untouched; coordinator wires `apps.orders.cash_reimbursements_api` under `/api/v1/` |
| `backend/apps/finance/adjustments.py` (`record_cash_reimbursement`) | Posts balanced, idempotent `LedgerEntry` (`reference=order:{pk}:cash_reimbursement:{pk}`) when status transitions to `completed` | Invoked unchanged through `submit_cash_action`; API reads `LedgerEntry` reference for display only |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, `grant.finance=True`, and optional matching `X-Identity-ID`.
  - For `POST /api/v1/staff/cash-reimbursements/actions`: additionally requires matching `grant_id` in the JSON body (`core.require_scope(request, "finance")` via `console_denial`) and a valid `X-CSRFToken` (`django.views.decorators.csrf.csrf_protect` via `core.endpoint`).
- **Denied:**
  - Unauthenticated, expired/revoked session, revoked grant, closed/unverified user, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - Customer, restaurant, driver, unverified MFA platform session, `can_manage`-only, `operations`-only, `support`-only, `cashier`-only, native `Bearer` session, or missing/mismatched `grant_id` on POST: **`403 {"error": "forbidden"}`**.
  - Missing or invalid CSRF token on cookie-session POST: **`403`** from Django CSRF protection.
  - Unsupported HTTP methods: **`405 {"error": "method_not_allowed"}`**.
  - All JSON responses carry **`Cache-Control: private, no-store`** (or `@never_cache` including `private` and `no-store`).
- **Customer privacy & Flutter compatibility:**
  - Customer order endpoint (`GET /api/v1/account/orders/{id}`) continues to use `cash_returns(order)` returning only `kind`, `status`, `amount`, `currency`, `created_at` — never `claim`, `reason`, `evidence`, or staff `actor` email.
  - Existing native/Flutter APIs are untouched. Native `Bearer` tokens are rejected `403` on all three browser-only `/staff/cash-reimbursements*` endpoints.

## Reads, Actions, Filters, and Outputs

| Operation | Endpoint | Auth / Checks | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| List cash reimbursements | `GET /api/v1/staff/cash-reimbursements` | `console_denial(request, "finance")` | Query: `q` (max 120; matches `claim`, `order.reference`, `reason`), `status` (`""`/`pending`/`failed`/`completed`), `reference` (exact order ref, max 24), `claim` (exact claim ref, upper-cased, max 64), `page` (1..10000), `page_size` (1..50, default 25) | `StaffCashReimbursementList`: bounded `items` (with `events`, actor emails/timestamps, `order` summary, `cash_collected`, `reserved_amount`, `available_amount`, `allowed_actions`, `ledger_entry_reference`, `no_transfer_notice`), pagination metadata, `summary` counts (`total`, `pending`, `failed`, `completed`), normalized `filters` | `400` (`invalid_query`, `invalid_status`, `invalid_reference`, `invalid_claim`, `invalid_page`, `invalid_page_size`), `401`, `403`, `405` |
| Check order cash eligibility | `GET /api/v1/staff/cash-reimbursements/eligibility` | `console_denial(request, "finance")` | Query: `reference` (required, single param, max 24) | `StaffCashReimbursementEligibility`: `eligible`, `reason_code`, `order` summary (`cash_collected`, `reserved_amount`, `available_amount`, `has_promotion`, `promotion_code`, `line_count`), `existing_reimbursements`, `promotion_lines` (net paid, already reserved, remaining per line & `fee`) | `400` (`invalid_query`, `invalid_reference`), `401`, `403`, `404` (`order_not_found`), `405` |
| Record approval or transition | `POST /api/v1/staff/cash-reimbursements/actions` | `console_denial(request, "finance")` + `csrf_protect` + `@transaction.atomic` + `submit_cash_action` | JSON (`additionalProperties: false`): `grant_id`, `action` (`approve`/`complete`/`fail`/`retry`), `claim`, `evidence`; for `approve`: `reference`, `amount`, `reason`, optional `line_allocations`; for transitions: `revision` | `StaffCashReimbursementActionResponse`: updated `item` (`StaffCashReimbursementItem`), `action`, `no_transfer_notice: true`, `message_code: "recorded"` (`200`) | `400` (`invalid`, `invalid_payload`, `invalid_action`), `401`, `403` (`forbidden`, CSRF), `405`, `409` (`conflict`) |

### State Transitions, Concurrency, and Duplicate Safety

- **Permitted transitions (enforced exclusively by Django `submit_cash_action`):**
  - `approve`: creates `pending` reimbursement (`revision=1`) only if order is `cash_on_delivery`, `payment_status="paid"`, `trip.proof.cash_collected > 0`, `trip.proof.currency == order.currency`, `amount + reserved <= cash_collected`, and optional `line_allocations` are valid.
  - `complete`: `pending -> completed` (matching `revision`, non-empty `evidence`). Posts balanced `LedgerEntry` once via `record_cash_reimbursement`.
  - `fail`: `pending -> failed` (matching `revision`, non-empty `evidence`). Reserves amount until retried under the same claim.
  - `retry`: `failed -> pending` (matching `revision`, non-empty `evidence`).
- **No duplicate payout or accounting entry:**
  - `CashReimbursement.claim` is unique (upper-cased). Duplicate claim (case-insensitive) raises `IntegrityError` -> `409 {"error": "conflict"}`.
  - `Order.objects.select_for_update(of=("self",))` serializes concurrent approvals; `order.save(update_fields=["updated_at"])` invalidates stale repeatable-read snapshots.
  - `CashReimbursement.objects.select_for_update()` plus optimistic `revision` prevents duplicate or stale transitions (`409 {"error": "conflict"}`).
  - `LedgerEntry` uses deterministic unique `reference = "order:{order_id}:cash_reimbursement:{reimbursement_id}"` with `get_or_create`.
- **Recovery after disconnect / uncertain write:**
  - UI **never** auto-retries a `POST` on network error, abort, or `>= 500`.
  - UI presents an uncertain-outcome alert with a button to **recheck the latest claim history** (`GET /api/v1/staff/cash-reimbursements?claim=...`) before retrying.
- **No money movement notice:**
  - Every `200` action response and UI confirmation states clearly that no money was transferred by BloomBite.

## Incoming Links and Safe Deep-Link Preservation

- `/admin` overview card and sidebar link (`cash_reimbursements` section in `backend/apps/accounts/overview.py`, group `payments_ops`) resolve via `resolveConsoleHref("payments_ops", rollout_groups, "/admin/cash-reimbursements", "/api/v1/staff/console/cash-reimbursements")`.
- Safe GET query params preserved on `/admin/cash-reimbursements`: `q`, `status`, `reference`, `claim`, `page`, `page_size`.
- Sensitive params (`email`, `phone`, `token`, `grant_id`, `csrfmiddlewaretoken`, `password`, `secret`, `otp`, `totp`, `code`, `authorization`, `cookie`, `session`, `bb_session`, `next`, `redirect`, `return_to`, `returnto`) are never forwarded or preserved in redirects/returnTo.
- Outgoing fallback links on Next.js use full-page `<a href="...">` (no RSC prefetch):
  - Legacy console fallback: `/api/v1/staff/console/cash-reimbursements?legacy=1`
  - Ledger lookup (when `ledger` section is authorized in overview): `/api/v1/staff/console/ledger?reference=...` (or `/admin/finance/ledger?reference=...` via `buildDashboardSectionHref` once migrated)
  - `GET`/`HEAD` on `/api/v1/staff/console/cash-reimbursements` -> `/admin/cash-reimbursements` (allowlist: `page`).
  - `POST` requests to `/api/v1/staff/console/cash-reimbursements` are **never** redirected or replayed.
  - `?legacy=1`, `?format=json`, `?format=csv`, and `Accept: application/json` bypass redirects.

## Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console/cash-reimbursements` serves legacy HTML (`200 text/html`), `/admin` links to legacy console, and `/admin/cash-reimbursements` works directly when authorized.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=payments_ops`): `GET`/`HEAD` HTML navigations redirect with `302` and `Cache-Control: private, no-store`, `Vary: Accept, Cookie`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`; `POST` continues to hit `cash_console` directly.
- Revert by removing `payments_ops` from `DASHBOARD_ROLLOUT_GROUPS` (zero schema changes or data rollback required; both consoles read/write the exact same PostgreSQL tables).

## Acceptance Verification Files

- Django PostgreSQL + OpenAPI contract & concurrency suite: `backend/apps/orders/tests/test_cash_reimbursements_contract.py` (imports `SPEC` from `apps.catalog.tests.api.helpers`).
- Playwright E2E, responsive/RTL/dark/focus/touch, bounded-fetch, uncertain-write recovery, and visual regression suite: `e2e/identity-cash_reimbursements.spec.ts`.
