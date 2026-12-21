# Migration Parity Checklist — Ticket #154 (Prepare and Inspect Financial Terms Versions)

Parent epic: **#121**
Rollout group: **`finance_core`** (`DASHBOARD_ROLLOUT_GROUPS=finance_core`, default **`off`**)
Legacy HTML retained until cutover **#163**.

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Reuse |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform chrome, RTL/LTR/theme toggle, capability-gated navigation | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` |
| `backend/apps/finance/templates/finance/terms.html` | Restaurant & order reference filter, new draft agreement form, agreement version cards (update draft, sign off payout evidence, approve), checkout terms snapshots table | `/admin/finance/terms` (`src/app/(dashboard)/admin/finance/terms/{page.tsx,terms-console.tsx,terms.module.css}`) |
| `backend/apps/finance/views.py` (`terms_console`, `terms_list`, `terms_create`, `terms_update`, `terms_sign_off`, `terms_approve`, `terms_orders`, `terms_settlement_check`) | Browser-only MFA-verified `finance` guard, strict UTC/decimal validation, revision locking, evidence sign-off & overlap checks, immutable approved rows, audit logging | Reused directly by `backend/apps/finance/terms_api.py` under `/api/v1/staff/terms*` **with zero edits to finance core or legacy HTML** |
| `backend/apps/finance/terms.py` (`FinanceTerms`, `OrderTermsSnapshot`, `applicable_terms`, `assert_settlement_eligible`, `serialize_terms`, `serialize_snapshot`) | Commercial terms models, `[effective_from, effective_to)` lookup, checkout snapshot immutability, settlement eligibility guard | Reused verbatim by `terms_api.py`; no schema or accounting rule changes |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, and `finance=True` (`console_denial(request, "finance")`).
- **Denied:**
  - Anonymous, expired/revoked session, revoked grant, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - Customer, restaurant owner/manager/kitchen, driver, unverified MFA platform session, `can_manage`-only, `operations`-only, `support`-only, or native `Bearer` session: **`403 {"error": "forbidden"}`**.
  - Missing or mismatched `grant_id` on `POST`: **`403 {"error": "forbidden"}`** (via `core.require_scope(request, "finance")`).
  - Missing or invalid `X-CSRFToken` on browser `POST`: **`403`**.
  - All JSON responses set **`Cache-Control: private, no-store`**.
  - `terms-agent@example.test`: verified active user, active `platform` grant with `finance=True` (`can_manage=False`, `operations=False`, `support=False`), password `BB02_PASSWORD`.
  - `terms-restricted@example.test`: verified active user, active `platform` grant with `finance=False` (`support=True`, `can_manage=False`, `operations=False`), password `BB02_PASSWORD`.
- **Flutter / native compatibility:** Existing checkout, quote, order, and native APIs are untouched; native `Bearer` calls to `/api/v1/staff/terms*` return `403`.

## Reads, Actions, Filters, and Outputs

| Operation | Endpoint | Auth / CSRF | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| List versions & compare applicable | `GET /api/v1/staff/terms` | `console_denial("finance")` | Query: `restaurant_id`, `currency`, `status` (`draft \| approved`), optional `at` (UTC ISO-8601; requires `restaurant_id` + `currency`) | `{ terms, total_count, truncated, summary, applicable, restaurants, currencies, filters }` (capped at 100 versions ordered `-effective_from, -created_at, id`) | `400`, `401`, `403`, `405` |
| Create draft | `POST /api/v1/staff/terms/create` | `console_denial("finance")` + `require_scope` + CSRF | JSON: `grant_id`, `restaurant_id`, policy fields, `effective_immediately` / `effective_from` / `effective_to`, optional evidence, `reason` | `201 { terms }` | `400`, `401`, `403`, `404`, `405`, `409` |
| Update draft | `POST /api/v1/staff/terms/update` | Same as above | JSON: `grant_id`, `terms_id`, `revision`, changed fields, `reason` (clears prior sign-off when policy/evidence ref changes) | `200 { terms }` | `400`, `401`, `403`, `404`, `405`, `409` (`terms_immutable`, `stale_revision`, `retroactive_effective_date`, `terms_conflict`) |
| Sign off payout evidence | `POST /api/v1/staff/terms/sign-off` | Same as above | JSON: `grant_id`, `terms_id`, `revision`, `payout_evidence_ref`, `payout_evidence_note`, `reason` | `200 { terms }` | `400`, `401`, `403`, `404`, `405`, `409` |
| Approve & activate | `POST /api/v1/staff/terms/approve` | Same as above | JSON: `grant_id`, `terms_id`, `revision`, `reason` | `200 { terms }` (row immutable; serializes per restaurant) | `400`, `401`, `403`, `404`, `405`, `409` (`evidence_signoff_required`, `terms_overlap`, `retroactive_effective_date`, `stale_revision`, `terms_immutable`, `terms_conflict`) |
| List order snapshots | `GET /api/v1/staff/terms/orders` | `console_denial("finance")` | Query: `restaurant_id`, `order_id`, `reference`, `settlement_eligible` | `{ orders }` (capped at 100 ordered `-captured_at, -id`) | `400`, `401`, `403`, `405` |
| Check settlement eligibility | `GET /api/v1/staff/terms/settlement-check` | `console_denial("finance")` | Query: `order_id` or `reference` | `200 { eligible: true, order_id, reference, snapshot }` | `400`, `401`, `403`, `404`, `405`, `409 { eligible: false, error: "settlement_ineligible", reason, order_id, reference }` |

## Side Effects and Never-Replay Rules

- All decisions stay in Django (`views._do_create`, `_do_update`, `_do_sign_off`, `_do_approve`, `applicable_terms`, `assert_settlement_eligible`).
- Approved agreements are strictly immutable; edits to a draft clear prior payout evidence sign-off.
- Approval validates sign-off, non-retroactive UTC window, and non-overlapping approved ranges under `select_for_update` + `Restaurant` serialization.
- `approve` requires explicit `ConfirmDialog` confirmation in the UI.
- `409` conflicts show `ConflictBanner` prompting explicit refresh before retrying.
- Uncertain writes (network errors, timeouts, 5xx) never auto-retry; UI directs staff to refresh and recheck version state/audit before retrying.
- Legacy `POST /api/v1/staff/console/terms*` is **never redirected or replayed**.

## Incoming Links, Safe GET Context, and Rollout Fallback

- `/admin` overview and sidebar (`backend/apps/accounts/overview.py`) already map `terms` under group `finance_core`, `href: "/admin/finance/terms"`, `legacy_href: "/api/v1/staff/console/terms"`.
- `/admin/finance/terms` preserves only safe query params (`restaurant_id`, `currency`, `status`, `at`, `reference`, `order_id`, `settlement_eligible`) across reloads and `/sign-in?returnTo=...` redirects.
  - Mount `path("api/v1/", include("apps.finance.terms_api"))` in `backend/config/urls.py` (or `backend/apps/finance/urls.py`).
  - Add `/api/v1/staff/console/terms` → `/admin/finance/terms` (allowing only `restaurant_id` UUID and `reference`) to `allowedConsoleRedirect` in `src/app/api/v1/[...path]/route.ts`.
  - Add `maybe_redirect_console(request, "finance_core", "/admin/finance/terms", allowed_params=("restaurant_id", "reference"))` on `GET` only after `console_denial` in `backend/apps/finance/views.py` (`terms_console`).
  - Add visual regression fixtures/baselines for `/admin/finance/terms` in `visual/` covering `ar`/`en` × `light`/`dark` × `phone`/`tablet`/`desktop` plus empty/error/conflict/dialog slices.
- **Fallback:** Default `DASHBOARD_ROLLOUT_GROUPS=""` keeps legacy HTML at `/api/v1/staff/console/terms` (`200 text/html`). Removing `finance_core` reverts instantly with zero DB rollback; `?format=json`, `Accept: application/json`, `?legacy=1`, and `POST` never redirect.

## Acceptance Checks & Known Gaps

- Contract & PostgreSQL tests: `backend/apps/finance/tests/test_terms_contract.py` (uses `SPEC` from `apps.catalog.tests.api.helpers` against merged OpenAPI spec).
- Playwright journey tests: `e2e/identity-terms.spec.ts` (uses `terms-agent@example.test` and `terms-restricted@example.test`).
- Existing finance core tests: `backend/apps/finance/tests/test_93.py` (unchanged).
  - Visual regression baselines in `visual/` are outside #154 file ownership and must be added after spec merge.
  - Legacy `terms_console` GET redirect wiring in `backend/apps/finance/views.py` and `src/app/api/v1/[...path]/route.ts` is outside #154 file ownership.
