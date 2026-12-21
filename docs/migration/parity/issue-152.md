# Migration Parity Checklist — Ticket #152 (Moderate Reported Restaurant Reviews)

Parent epic: **#121**
Rollout group: **`reports`** (`DASHBOARD_ROLLOUT_GROUPS=reports`, default **`off`**)
Legacy HTML retained until cutover **#163**.

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Reuse |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform header, RTL/LTR/theme chrome, capability-gated navigation | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` |
| `backend/apps/reports/templates/reports/console.html` | Status filter tabs (`open`, `resolved`, `all`), paginated flagged review cards with private report details, retain/hide rationale forms, resolved metadata, and latest 50 moderation decisions audit table | `/admin/reports` (`src/app/(dashboard)/admin/reports/page.tsx`, `src/app/(dashboard)/admin/reports/review-reports.tsx`, `src/app/(dashboard)/admin/reports/review-reports.module.css`) |
| `backend/apps/reports/views.py` (`moderation_console`) | Browser-only MFA-verified `support` guard, paginated `ReviewReport` query, latest 50 `ModerationDecision` query, POST decision handling | `GET`/`POST /api/v1/staff/review-reports` (`backend/apps/reports/review_reports_api.py`) **reusing `console_denial(request, "support")` and `apps.reports.services.record_decision` directly without modifying legacy HTML or services** |
| `backend/apps/reports/services.py` (`record_decision`) | Locked transaction (`Review` → `ReviewReport`), resolves all open reports on same review, updates `Review.status` when hidden, records `ModerationDecision` and `OperatorEvent(action=f"review_report_{decision}")` | Reused verbatim by `review_reports_api.py`; legacy behavior preserved identically |
| `POST /api/v1/account/review-reports` | Public/authenticated visitor report submission | Unchanged |
| `GET /api/v1/account/public-reviews`, `GET /api/v1/account/public-ratings` | Public restaurant reviews and rating aggregates (excludes `status="hidden"`) | Unchanged; verified after reload in E2E and contract tests |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, and `support=True` (`console_denial(request, "support")`).
- **Denied:**
  - Unauthenticated, expired/revoked session, revoked grant, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - Customer, restaurant owner/manager/kitchen, driver, unverified MFA platform session, `can_manage`-only, `operations`-only, `finance`-only, or native `Bearer` session: **`403 {"error": "forbidden"}`**.
  - Missing or mismatched `grant_id` on `POST`: **`403 {"error": "forbidden"}`** (via `core.require_scope(request, "support")`).
  - Missing or invalid `X-CSRFToken` on browser `POST`: **`403`** (enforced by Django CSRF protection).
  - All JSON responses carry **`Cache-Control: private, no-store`**.
  - `review_reports-agent@example.test`: verified user, active `platform` grant with `support=True` (`can_manage=False`, `operations=False`, `finance=False`), password `BB02_PASSWORD`.
  - `review_reports-restricted@example.test`: verified user, active `platform` grant with `support=False` (e.g. `finance=True`, `can_manage=False`, `operations=False`), password `BB02_PASSWORD`.
- **Flutter/native compatibility:** Existing `/api/v1/account/review-reports`, `/api/v1/account/public-reviews`, `/api/v1/account/public-ratings`, `/auth/*`, and native APIs are untouched. Native `Bearer` requests to `/api/v1/staff/review-reports` are rejected with `403`.

## Reporter Identity Protection

- Legacy HTML (`reports/console.html`) displayed `User #<reporter_id>` for signed-in reporters.
- The new JSON API (`GET /api/v1/staff/review-reports`) and UI (`/admin/reports`) **omit `reporter_id` completely**, returning only `reporter_type: "registered" | "anonymous"`.
- Neither reporter nor review author `email`, `name`, `phone`, `user_id`, or `customer_id` is ever exposed in responses or views.
- Moderator `actor_id` and `resolved_by_id` remain present in the moderation audit trail to preserve accountability parity.

## Reads, Actions, Filters, and Outputs

| Operation | Endpoint | Auth / CSRF | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| Report queue + audit history read | `GET /api/v1/staff/review-reports` | `console_denial("support")` | Query: `status` (`open \| resolved \| all`, default `open`), `page` (`1..10000`, default `1`), `page_size` (`1..50`, default `30`); rejects unknown or duplicate params | `{ status, page, page_size, total_count, total_pages, has_next, has_previous, items: ReviewReportItem[], decisions: ReviewReportDecisionAuditItem[] }` (`items` ordered `-created_at, -id`; `decisions` latest 50 ordered `-created_at, -id`) | `400` (`invalid_query`, `invalid_status`, `invalid_page`, `invalid_page_size`), `401`, `403`, `405` |
| Retain or hide decision | `POST /api/v1/staff/review-reports` | `console_denial("support")` + `require_scope("support")` + `X-CSRFToken` + `X-Identity-ID` | JSON: `{ grant_id, report_id, decision: "retain" \| "hide", rationale }` (`rationale` 1..500 printable chars, trimmed) | `{ decision: ReviewReportDecisionAuditItem }`; updates `Review.status` to `hidden` on `hide`, resolves all open reports for the same review, creates `ModerationDecision`, records `OperatorEvent` (`review_report_retained` / `review_report_hidden`) | `400` (`invalid_payload`, `invalid_decision`, `invalid_rationale`), `401`, `403`, `404` (`report_not_found`), `405`, `409` (`already_decided`) |

## Actions, Side Effects, and Never-Replay Rules

- Consistent row lock order (`Review` → `ReviewReport`) inside `record_decision` guarantees concurrent or repeated moderation returns `409 already_decided` without duplicating `ModerationDecision` or `OperatorEvent` rows.
- Hiding a review resolves all open reports for that review, hides the review from public listings/ratings/filters, and blocks new reports on it (`404`).
- Retaining a review keeps `Review.status == "published"` and resolves all open reports for that review.
- `hide` requires explicit `ConfirmDialog` confirmation in `/admin/reports`.
- `409 already_decided` displays `ConflictBanner` and prompts an explicit refresh of the queue and audit history before any further action.
- Uncertain writes (network errors, timeouts, 5xx) never auto-retry; UI warns the moderator to recheck the queue and audit history before retrying.
- Legacy `POST /api/v1/staff/console/review-reports` is **never redirected or replayed** during rollout.

## Incoming Links and Safe GET Context

- `/admin` overview card and sidebar link (`review_reports` section in `backend/apps/accounts/overview.py`) already use rollout group `reports`, `href: "/admin/reports"`, `legacy_href: "/api/v1/staff/console/review-reports"`.
- Rollout wiring
  - `path("api/v1/", include("apps.reports.review_reports_api"))` in `backend/config/urls.py` (or `backend/apps/reports/urls.py`).
  - `/api/v1/staff/console/review-reports` → `/admin/reports` to `allowedConsoleRedirect` in `src/app/api/v1/[...path]/route.ts` (allow only `status` in `open|resolved|all` and `page` in `[1-9]\d{0,4}`).
  - `maybe_redirect_console(request, "reports", "/admin/reports", allowed_params=("status", "page"))` in `backend/apps/reports/views.py` on `GET` only (after `console_denial`).
- `/admin/reports` preserves only safe `status`, `page`, and `page_size` across deep links, reloads, and `/sign-in?returnTo=...` redirects.
- Provides safe navigation link back to legacy console (`/api/v1/staff/console/review-reports`).

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console/review-reports` renders legacy HTML (`200 text/html`), `/admin` links to `/api/v1/staff/console/review-reports`, and `/admin/reports` works directly when authorized.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=reports`): safe `GET`/`HEAD` HTML requests to `/api/v1/staff/console/review-reports` issue `302` (`Cache-Control: private, no-store`, `Vary: Accept, Cookie`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`) to `/admin/reports` preserving only `status` and `page`; `?format=json`, `Accept: application/json`, `?legacy=1`, and `POST` never redirect.
- Revert by removing `reports` from `DASHBOARD_ROLLOUT_GROUPS` (no DB rollback; both views share `ReviewReport`, `ModerationDecision`, and `OperatorEvent`).

## Missing Parity / Integration Notes

- Existing `e2e/identity-moderation.spec.ts` covers legacy HTML console; `e2e/identity-review_reports.spec.ts` covers `/admin/reports`.
- Legacy HTML `User #<reporter_id>` is intentionally replaced by `reporter_type` (`registered` | `anonymous`) in the JSON API and Next.js UI for stronger reporter privacy.
- Review photos moderation is not part of `backend/apps/reports/views.py` (handled separately in `reviews`/`review-photos`).

## Acceptance Tests

- Django + PostgreSQL + OpenAPI contract suite: `backend/apps/reports/tests/test_review_reports_contract.py`.
- Playwright E2E suite: `e2e/identity-review_reports.spec.ts`.
- Existing regression suite: `backend/apps/reports/tests/test_reports.py`.
