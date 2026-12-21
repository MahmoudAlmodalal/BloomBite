# Migration Parity Checklist — Ticket #145 (Reconcile Delayed Payment Attempts)

Parent epic: **#121**
Rollout group: **`payments_ops`** (`DASHBOARD_ROLLOUT_GROUPS=payments_ops`, default **`off`**)
Legacy HTML retained until cutover **#163** (`GET`/`POST /api/v1/staff/console/payments`).

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Deferral |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform chrome, RTL/LTR/theme, capability-gated nav | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` |
| `backend/apps/orders/templates/orders/reconcile.html` | Unresolved queue (`25`/page), `reference` lookup form, `Unresolved payments` reset link, order heading (`reference · payment_status`), ordered `PaymentEvent` timeline (`timestamp · …attempt8 masked · …refund8? · exact amount currency · kind · outcome`), operator `payment_recheck` checks (operations only), and `evidence` + `resolution` POST form (operations only, unresolved only) | `/admin/payments` (`src/app/(dashboard)/admin/payments/page.tsx` + `reconciliation-view.tsx`) consuming `GET /api/v1/staff/payments` and `POST /api/v1/staff/payments/reconcile`. Legacy fallback link to `/api/v1/staff/console/payments` preserved. |
| `backend/apps/orders/reconcile.py` (`payment_console`, `_review`, `_reconcile`) | Staff-only payment review and atomic reconciliation using `hosted.recheck`, `refunds.recheck_refunds`, `payments.available_payment_methods`, `payments.valid_payment_form`, `accounts.audit.record`, and `accounts.console.console_denial` | Untouched legacy HTML handler. New JSON API module `backend/apps/orders/reconciliation_api.py` reuses the exact same services and guards without changing accounting, payment rules, or DB schema. |
| `backend/apps/orders/reconcile_urls.py` | Routes `staff/console/payments` | Untouched until coordinator wires `payments_ops` GET/HEAD rollout redirect and cutover `#163`. |

## Roles, Workspaces, and Access Control

- **Read (`GET /api/v1/staff/payments`):**
  - **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, and **`operations`** (`can_manage or operations`) **OR `support`** capability.
    - `operations` receives `can_check: true` and `checks[]` (redacted `payment_recheck` operator audit notes).
    - `support`-only receives `can_check: false` and **`checks: []`** (audit evidence/resolution notes never exposed).
  - **Denied:**
    - Anonymous, expired/revoked session, revoked grant, closed/unverified user, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
    - `finance`-only, unverified MFA platform session, native `Bearer` session, customer, restaurant, or driver: **`403 {"error": "forbidden"}`**.
- **Write (`POST /api/v1/staff/payments/reconcile`):**
  - **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, **`operations`** capability (`can_manage or operations`), valid **CSRF token** (`X-CSRFToken`), and matching tab **`grant_id`** (locked and re-verified inside `transaction.atomic()` via `console_denial(request, "operations")` -> `core.require_scope`).
  - **Denied:**
    - Anonymous, revoked, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
    - `support`-only, `finance`-only, unverified MFA, native `Bearer`, customer, restaurant, driver, missing/wrong `grant_id`, or missing/invalid CSRF token: **`403`**.
- **Sensitive Data Protection:**
  - Full `PaymentAttempt.id` / provider session URLs (`/api/v1/payments/simulator/...`) are **never** serialized in JSON responses or rendered in UI — only the trailing 8-character suffix (`…XXXXXXXX`) and `masked_reference`.
  - Customer email, destination, and internal adjustment details (`"Signed adjustment"`) are never returned.
  - All responses carry **`Cache-Control: private, no-store`**.
  - Unsupported HTTP methods return **`405 {"error": "method_not_allowed"}`**.
- **Flutter/native compatibility:** Existing `/auth/session`, `/account/orders*`, `/payments/simulator/*`, `/payments/callback`, `/workspace/*`, and `/delivery/*` routes are completely untouched.

## Reads, Filters, Actions, and Outputs

| Operation | Endpoint | Auth / Checks | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| List unresolved or lookup by reference | `GET /api/v1/staff/payments` | `operations` OR `support` (`console_denial`) | `reference` (optional, trimmed uppercase, max 24 chars, no NUL), `page` (`1..10000`, default `1`), `page_size` (`1..50`, default `25`); rejects unknown/duplicate params | `{ can_check, reference, items[], page, page_size, total_count, total_pages, has_next, has_previous, legacy_url }`; each item includes `id`, `reference`, `order_status`, `payment_status`, `payment_method`, `currency`, exact `total`, `unresolved`, `created_at`, `attempts[]` (suffix only), `timeline[]` (exact event/refund amount + currency), `checks[]` (operations only) | `400` (`invalid`, `invalid_query`, `invalid_page`, `invalid_page_size`), `401`, `403`, `405` |
| Recheck and record review | `POST /api/v1/staff/payments/reconcile` | `operations` + CSRF + `grant_id` (`console_denial` inside `transaction.atomic`) | JSON body `{ grant_id, reference (1..24), evidence (1..200), resolution (1..200) }`; rejects extra/missing/blank/oversized fields | `{ result: "resolved" \| "open", resolved, reference, order_status, payment_status, audit_status: 200 \| 202, item }` — triggers `recheck_refunds(order)` (only if open refund event) and `recheck(order)` (when electronic method enabled), clears resolved non-refund conflicts, records one `OperatorEvent(action="payment_recheck")` | `400` (`invalid`), `401`, `403`, `405`, `409` (`conflict` \| `retry`) |

## Write Safety and Delayed Reconciliation Semantics

- Mutations serialize on `Order.objects.select_for_update()` inside `transaction.atomic()`.
- Existing `recheck(order)` verifies the provider ledger directly (`attempt.provider_status`), ignores client redirect data, enforces exact `amount == order.total` and `currency == order.currency`, records `lookup` events, releases the order **once** on confirmed `paid`, preserves failure on confirmed `failed`, and triggers `auto_reverse` if fulfillment became unavailable.
- Existing `recheck_refunds(order)` resolves `pending`/timed-out refunds without submitting a second reversal.
- Repeat reconciliation after all `needs_review` events are cleared returns **`409 {"error": "conflict"}`** with zero additional financial effect.
- Uncertain writes (network drop, `5xx`, or aborted fetch) are **never** automatically retried; the UI instructs the operator to refresh/recheck the current payment state before retrying.
- Legacy `POST /api/v1/staff/console/payments` is never redirected or replayed.

### Safe GET Context Preservation

- Safe filters live in `/admin/payments` query params: `reference`, `page`, `page_size`.
- Deep-linking `/admin/payments?reference=BB-XXXXXXXX` or returning from `/sign-in` / MFA preserves `reference` and `page` while `resolveDashboardReturnTo` strips sensitive params (`token`, `email`, `grant_id`, `csrfmiddlewaretoken`, etc.).
- No dynamic UUID path segments are used.

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console/payments` renders legacy HTML (`200 text/html`), `/admin` links to the legacy console, and `/admin/payments` remains directly accessible to authorized staff.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=payments_ops`): legacy `GET`/`HEAD` HTML navigations redirect (`302`, `private, no-store`) to `/admin/payments` (preserving safe `reference` and `page`). `POST` writes are never redirected or replayed.
- Rollback removes `payments_ops` from `DASHBOARD_ROLLOUT_GROUPS` with zero DB changes.

## Missing Parity / Deferred Items

- Legacy `reconcile.html` inline forms remain available at `/api/v1/staff/console/payments` as rollout fallback until `#163`.
- Refund issuance console (`/admin/refunds`) and provider statement reconciliation (`/admin/finance/reconcile/provider`) remain separate tickets.
- Customer-facing payment simulator HTML (`/api/v1/payments/simulator/<uuid>`) and signed callback endpoint (`/api/v1/payments/callback`) remain untouched.

## Acceptance Tests & Provisioned Fixtures

- **OpenAPI + Django PostgreSQL contract suite:** `backend/apps/orders/tests/test_reconciliation_contract.py` (imports `SPEC` from `apps.catalog.tests.api.helpers` against merged spec; covers pending/confirmed/declined outcomes, exact currency amounts, masked references with zero session URL leaks, delayed callbacks + repeat reconciliation single financial effect, refund timeout reversal once, partial refund display without internal adjustments, auth/scope/MFA/CSRF/native-bearer/`X-Identity-ID` checks, `400`/`401`/`403`/`405`/`409`, `private, no-store`, and legacy HTML regression).
- **Playwright E2E suite:** `e2e/identity-reconciliation.spec.ts`
    - `reconciliation-agent@example.test`: `platform` grant with `operations=True` (MFA enrolled on first run).
    - `reconciliation-restricted@example.test`: `platform` grant with `support=True` only (`operations=False`, `can_manage=False`).
    - Seeded electronic orders covering pending/timeout (unresolved), confirmed/paid, and declined outcomes (or provisioned via `payments-mixed` + simulator calls in setup if available).
  - Verifies permitted reconciliation + reload persistence, restricted read-only view with audit notes hidden and no reconciliation form, safe GET context across sign-in, AR/EN + light/dark + 390/768/1440 zero horizontal overflow, keyboard focus, touch targets, visual regression coverage, loading/empty/denied/retry states, and bounded requests without duplicate fetches.
