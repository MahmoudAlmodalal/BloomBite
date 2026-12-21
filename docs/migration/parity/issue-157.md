# Migration Parity Checklist — Ticket #157 (Reconcile Provider Transactions and Discrepancies)

Parent epic: **#121**
Rollout group: **`finance_reconcile`** (`DASHBOARD_ROLLOUT_GROUPS=finance_reconcile`, default **`off`**)
Legacy HTML retained until cutover **#163**.

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Reuse |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform header, RTL/LTR/theme chrome, capability-gated navigation | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` |
| `backend/apps/finance/templates/finance/provider.html` | Period/currency/status/type/reference/report filter bar, import provider settlement JSON form, totals-by-currency summary table, paginated reconciled records table with match/payout badges, drill-down links, decision history & resolution forms, unreported expected prepaid records table, imported reports list | `/admin/finance/reconcile/provider` (`src/app/(dashboard)/admin/finance/reconcile/provider/page.tsx`, `provider-reconcile.tsx`, `provider-reconcile.module.css`) |
| `backend/apps/finance/provider.py` (`provider_console`) | Browser-only MFA-verified `provider_reconcile` guard, `_parse_filters`, `_parse_import_payload`, `_do_import`, `_do_resolve`, `_compute_totals`, `_serialize_report`, `_serialize_record`, `_unreported_expected` | `GET /api/v1/staff/provider-reconciliation`, `POST /api/v1/staff/provider-reconciliation/import`, `POST /api/v1/staff/provider-reconciliation/resolve` (`backend/apps/finance/provider_api.py`) **reusing existing helpers directly with zero changes to `provider.py`, `provider_models.py`, legacy HTML, or accounting/payment rules** |
| `backend/apps/finance/ledger_views.py` (`history`, `ledger_console`) | Order timeline / payment timeline (`finance` OR `provider_reconcile`) and ledger order drill-down (`finance` only) | Existing incoming links preserved in JSON `links` (`ledger_order` gated to `null` unless `grant.finance` is true) |
| `backend/apps/finance/provider_models.py` | Immutable `ProviderReport`, `ProviderRecord`, append-only `ProviderDecision` | Reused unchanged (no database changes or migrations) |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, and `provider_reconcile=True` (`console_denial(request, "provider_reconcile")`).
- **Restricted detail scoping:**
  - `provider_reconcile=True`, `finance=False`: full reconciliation read/import/resolve, `order_timeline` and `payment_timeline` drill-down links; `can_view_ledger: false` and `links.ledger_order: null`.
  - `provider_reconcile=True`, `finance=True`: additionally receives `can_view_ledger: true` and `links.ledger_order` pointing to `/api/v1/staff/console/ledger?reference=<order_reference>`.
- **Denied:**
  - Unauthenticated, expired/revoked session, revoked grant, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - Customer, restaurant owner/manager/kitchen, driver, unverified MFA platform session, `can_manage`-only, `operations`-only, `support`-only, `finance`-only (without `provider_reconcile`), `cashier`-only, or native `Bearer` session: **`403 {"error": "forbidden"}`**.
  - Missing or mismatched `grant_id` on `POST`: **`403 {"error": "forbidden"}`** (via `core.require_scope(request, "provider_reconcile")`).
  - Missing or invalid `X-CSRFToken` on browser `POST`: **`403`** (enforced by Django CSRF protection).
  - All JSON responses carry **`Cache-Control: private, no-store`**.
  - `provider-agent@example.test`: verified user, active `platform` grant with `provider_reconcile=True` (`finance=False`, `operations=False`, `support=False`, `can_manage=False`), password `BB02_PASSWORD`.
  - `provider-restricted@example.test`: verified user, active `platform` grant with `provider_reconcile=False` (`finance=True`, `operations=False`, `support=False`, `can_manage=False`), password `BB02_PASSWORD`.
- **Flutter/native compatibility:** Existing `/auth/*`, customer payment/order endpoints, and callbacks are untouched. Native `Bearer` requests to `/api/v1/staff/provider-reconciliation*` are rejected with `403`.

## Reads, Actions, Filters, and Outputs

| Operation | Endpoint | Auth / CSRF | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| Read reports, records, unreported expected & totals | `GET /api/v1/staff/provider-reconciliation` | `console_denial("provider_reconcile")` | Query: `start`, `end`, `currency`, `status` (`matched \| missing \| duplicated \| mismatched \| disputed \| unresolved \| resolved`), `record_type` (`payment \| refund`), `reference`, `report_id` (UUID), `page` (positive int); rejects unknown or duplicate params | `{ filters, reports, records, unreported_expected, totals_by_currency, page, total_count, total_pages, has_next, has_previous, can_view_ledger, legacy_url }` (records paginated at 25/page, up to 20 recent reports) | `400` (`invalid`, `invalid_query`), `401`, `403`, `405` |
| Import settlement report JSON | `POST /api/v1/staff/provider-reconciliation/import` | `console_denial("provider_reconcile")` + `require_scope("provider_reconcile")` + `X-CSRFToken` + `X-Identity-ID` | JSON: `{ grant_id, start, end, currency, report_key?, provider_name?, records }` (`records` array up to 500 rows) | Same envelope filtered to `report_id` plus `{ report, reprocessed, notice }`; **`201`** on new report (`notice: "imported"`), **`200`** on identical replay (`reprocessed: true`, `notice: "reprocessed"`) | `400` (`invalid`, `invalid_records`), `401`, `403`, `405`, `409` (`report_conflict`, `conflict`, `retry`) |
| Record discrepancy decision | `POST /api/v1/staff/provider-reconciliation/resolve` | `console_denial("provider_reconcile")` + `require_scope("provider_reconcile")` + `X-CSRFToken` + `X-Identity-ID` | JSON: `{ grant_id, record_id, revision, decision: "release" \| "dismiss" \| "hold", evidence, reason }` | Same envelope plus `{ record, notice: "resolved" }`; appends `ProviderDecision`, updates `ProviderRecord` revision/resolution, recomputes prepaid `OrderClearance`, logs `OperatorEvent(action="provider_record_resolve")` | `400` (`invalid`), `401`, `403`, `404` (`record_not_found`), `405`, `409` (`stale_revision`, `already_resolved`, `conflict`, `retry`) |

## Actions, Side Effects, and Never-Replay Rules

- Lock ordering inherited verbatim from `apps.finance.provider`: `LoginSession/Grant` → `Order` (asc pk) → `ProviderReport` / `ProviderRecord` → `OrderClearance`.
- Re-importing the exact same `report_key` + canonical `content_digest` returns `200` with `reprocessed: true` and creates zero duplicate `ProviderReport` or `ProviderRecord` rows.
- Re-importing the same `report_key` with different content returns `409 report_conflict`.
- Resolving with an outdated `revision` returns `409 stale_revision`; resolving an already matched (non-held) or resolved record with `release`/`dismiss` returns `409 already_resolved`.
- Destructive/finalizing resolution decisions (`release`, `dismiss`) require explicit `ConfirmDialog` confirmation in `/admin/finance/reconcile/provider` before sending `POST`.
- Uncertain writes (network errors, timeouts, `5xx`) never auto-retry; UI warns staff to recheck the provider records and imported reports before retrying.
- Legacy `POST /api/v1/staff/console/provider` is **never redirected or replayed** during rollout.
- No accounting or payment rules are added or modified; `OrderClearance` updates remain strictly prepaid-only inside `_recompute_order_clearance`.

## Incoming Links and Safe GET Context

- `/admin` overview card and sidebar entry (`provider` in `backend/apps/accounts/overview.py`) already use rollout group `finance_reconcile`, `href: "/admin/finance/reconcile/provider"`, `legacy_href: "/api/v1/staff/console/provider"`.
  - `path("api/v1/", include("apps.finance.provider_api"))` in `backend/config/urls.py` (or `backend/apps/finance/urls.py`).
  - Add `/api/v1/staff/console/provider` → `/admin/finance/reconcile/provider` to `allowedConsoleRedirect` in `src/app/api/v1/[...path]/route.ts`, allowlisting only safe GET params: `start`, `end`, `currency`, `status`, `record_type`, `reference`, `report_id`, `page`.
  - Add `maybe_redirect_console(request, "finance_reconcile", "/admin/finance/reconcile/provider", allowed_params=("start", "end", "currency", "status", "record_type", "reference", "report_id", "page"))` on `GET` only in `backend/apps/finance/provider.py` (after `console_denial`).
- `/admin/finance/reconcile/provider` preserves safe GET filter params (`start`, `end`, `currency`, `status`, `record_type`, `reference`, `report_id`, `page`) across reloads, deep links, and `/sign-in?returnTo=...` redirects.
- Provides a direct link back to legacy console (`/api/v1/staff/console/provider`) preserving safe filter context.

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console/provider` serves legacy HTML (`200 text/html`), `/admin` links to `/api/v1/staff/console/provider`, and `/admin/finance/reconcile/provider` works directly when authorized.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=finance_reconcile`): safe `GET`/`HEAD` HTML requests to `/api/v1/staff/console/provider` issue `302` (`Cache-Control: private, no-store`, `Vary: Accept, Cookie`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`) to `/admin/finance/reconcile/provider` preserving only allowlisted GET params; `?format=json`, `Accept: application/json`, `?legacy=1`, and `POST` never redirect.
- Revert by removing `finance_reconcile` from `DASHBOARD_ROLLOUT_GROUPS` (no DB rollback; both interfaces share `ProviderReport`, `ProviderRecord`, `ProviderDecision`, and `OrderClearance`).

## Missing Parity / Integration Notes

- `backend/apps/finance/provider_api.py` must be included in `backend/config/urls.py` under `api/v1/`.
- Legacy `finance/history.html` and `finance/ledger.html` links remain unchanged; once tickets #153/#154 migrate those consoles, drill-down links can adopt their rollout-aware targets.
- Existing legacy regression suites remain untouched: `backend/apps/finance/tests/test_95.py`, `test_97.py`, `test_98.py`, `test_99.py`.

## Acceptance Tests

- Django + PostgreSQL + OpenAPI contract suite: `backend/apps/finance/tests/test_provider_contract.py`.
- Playwright E2E suite: `e2e/identity-provider.spec.ts`.
- Visual regression coverage: AR (RTL) & EN (LTR) × light/dark × phone/tablet/desktop screenshots asserted cleanly in Playwright without committing flaky snapshots.
