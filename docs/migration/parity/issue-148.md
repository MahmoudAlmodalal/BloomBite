# Migration Parity Checklist — Ticket #148 (Support Case Queue, Detail & Order Linking)

Parent epic: **#121**
Rollout group: **`support`** (`DASHBOARD_ROLLOUT_GROUPS=support`, default **`off`**)
Legacy HTML retained until cutover **#163**.
Scope boundary: **Queue, detail inspection, permitted order linking, and safe outgoing links only.** Investigation actions (assign, reassign, investigate, status, escalate, reply, internal note, resolve) are deferred to **#149**; refund request/review actions are deferred to **#150** and **#151**.

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Deferral |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform header, RTL/LTR/theme chrome, capability-gated navigation | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` |
| `backend/apps/support/templates/support/case_queue.html` | Paginated (25/page) support case queue with filters (`q`, `status`, `assignment`, `topic`, `escalated`) and links to detail | `/admin/support` (`src/app/(dashboard)/admin/support/page.tsx` + `case-queue.tsx`) calling `GET /api/v1/staff/support-cases` via generated `openapi-fetch` client; adds `priority` filter and `sort` while preserving safe GET context |
| `backend/apps/support/templates/support/case_detail.html` (read surface + links) | Case summary, linked order summary, public conversation, staff-only internal notes, staff-only escalation rationale, audit timeline, back & refund-request links | `/admin/support/detail?reference=SC-XXXXXXXX` (`src/app/(dashboard)/admin/support/detail/page.tsx` + `case-detail.tsx`) calling `GET /api/v1/staff/support-cases/detail`; mutation forms for investigation/reply/note/resolve stay in legacy console until **#149** |
| Order association on `SupportCase` (new JSON action for #148) | `SupportCase.order` is non-null FK to `orders.Order`; legacy console had no re-linking action | `POST /api/v1/staff/support-cases/link-order` (`backend/apps/support/case_queue_api.py`) allowing permitted same-customer order association with optimistic revision, idempotent `submission_key`, internal audit event, and `OperatorEvent` |
| `backend/apps/support/console.py` (`case_queue_console`, `case_detail_console`) | Browser-only HTML endpoints guarded by `console_denial(request, "support")` | Retained untouched for fallback until **#163**; new JSON endpoints live in `backend/apps/support/case_queue_api.py` and reuse `console_denial`, `_staff_case_qs`, `serialize_case`, `parse_case_reference`, `parse_uuid`, `validate_submission_key`, `payload_fingerprint`, `audit.record`, and localized label maps |
| `backend/apps/support/templates/support/finance_requests.html` | Refund request console linked from case detail | Deferred to **#150** / **#151**; detail view links via full-page `<a href="/api/v1/staff/console/support-refunds?reference=...">` |

## Roles, Workspaces, and Access Control

- **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, `grant.support=True`, and optional matching `X-Identity-ID`.
  - For `POST /api/v1/staff/support-cases/link-order`: additionally requires matching `grant_id` in the JSON body and valid `X-CSRFToken` (`django.views.decorators.csrf.csrf_protect`).
- **Denied:**
  - Unauthenticated, expired/revoked session, revoked grant, closed/unverified user, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
  - Customer, restaurant, driver, unverified MFA platform session, `can_manage`-only, `operations`-only, `finance`-only, native `Bearer` session, or missing/mismatched `grant_id` on POST: **`403 {"error": "forbidden"}`** (note: `can_manage` and `operations` do **not** imply `support`).
  - Missing or invalid CSRF token on cookie-session POST: **`403`** from Django CSRF protection.
  - Unsupported HTTP methods: **`405 {"error": "method_not_allowed"}`**.
  - All JSON responses carry **`Cache-Control: private, no-store`**.
- **Internal data protection:**
  - Customer endpoints (`/api/v1/account/support/cases*`) continue to filter `visibility="public"` and call `serialize_case(..., include_internal=False)`.
  - Order-linking events are persisted with `event_type="internal_note"` and `visibility="internal"` (enforced by DB check constraint `support_event_note_internal_only`), so internal rationale, staff email/IDs, and re-link metadata never appear in customer responses or notifications.
  - Cross-customer/unrelated order link attempts return **`403 {"error": "order_not_permitted"}`** with zero details about the unrelated order.
- **Flutter/native compatibility:** Existing customer, restaurant, driver, and native APIs are untouched. Native `Bearer` tokens are rejected `403` on all three browser-only `/staff/support-cases*` endpoints.

## Reads, Actions, Filters, and Outputs

| Operation | Endpoint | Auth / Checks | Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| List support cases | `GET /api/v1/staff/support-cases` | `console_denial(request, "support")` | Query: `q`, `status`, `assignment` (`all`/`mine`/`unassigned`), `topic`, `escalated` (`""`/`"1"`), `priority`, `sort` (`updated_desc`/`updated_asc`/`created_desc`/`created_asc`/`priority_desc`), `page` (1..10000), `page_size` (1..50, default 25) | `StaffSupportCaseQueuePage`: bounded `items`, pagination metadata, normalized `filters` (never includes message bodies, internal notes, or customer email/phone) | `400` (`invalid_query`, `invalid_status`, `invalid_assignment`, `invalid_topic`, `invalid_escalated`, `invalid_priority`, `invalid_sort`, `invalid_page`, `invalid_page_size`), `401`, `403`, `405` |
| Inspect support case | `GET /api/v1/staff/support-cases/detail` | `console_denial(request, "support")` | Query: `reference` (`SC-XXXXXXXX`, single param only) | `StaffSupportCaseDetail`: full `serialize_case(include_internal=True)` + localized labels, `order_link_locked`, `can_link_order`, and bounded `permitted_orders` (up to 50 orders owned by `case.customer_id`) | `400` (`invalid_query`), `401`, `403`, `404` (`case_not_found`), `405` |
| Associate permitted order | `POST /api/v1/staff/support-cases/link-order` | `console_denial(request, "support")` + `csrf_protect` + `@transaction.atomic` + `select_for_update()` | JSON (`additionalProperties: false`): `grant_id`, `reference`, `revision`, `submission_key`, exactly one of `order_reference` (`BB-XXXXXXXX`) or `order_id` (UUID), optional `reason` (max 500, staff-only) | `StaffSupportCaseLinkOrderResponse`: updated `StaffSupportCaseDetail` + `replayed` boolean (`200`) | `400` (`invalid`, `invalid_payload`), `401`, `403` (`forbidden`, `order_not_permitted`, CSRF), `404` (`case_not_found`, `order_not_found`), `405`, `409` (`conflict`, `case_closed`, `invalid_transition`, `order_link_locked`, `already_linked`) |

### Order-Linking Rules & Integrity

- Only orders owned by `case.customer_id` are permitted; orders belonging to any other customer are rejected with `403 {"error": "order_not_permitted"}` and audited with `status=403` without exposing target-customer or order metadata.
- Unknown order ID/reference returns `404 {"error": "order_not_found"}`.
- Only open cases without financial requests may change orders. The replacement must belong to the same customer. Django records the previous and new order on the internal event and in the audit log.
- Cases with any existing `SupportRefundRequest` return `409 {"error": "order_link_locked"}` so refund ledger invariants (`SupportRefundRequest.order == SupportCase.order`) remain intact.
- Attempting to link the already-linked order returns `409 {"error": "already_linked"}`.
- Optimistic concurrency checks `revision == case.revision` (stale revision returns `409 {"error": "conflict"}`).
- Idempotency checks `SupportCaseEvent(case, submission_key)` with `request_fingerprint`: same payload returns `200` with `replayed: true`; mismatched payload returns `409 {"error": "conflict"}`.
- On uncertain write outcomes (network error, abort timeout, or `5xx`), the UI **must recheck `GET /api/v1/staff/support-cases/detail`** before retrying and preserves the original `submission_key` so retries remain safe.
- Internal audit trail records `SupportCaseEvent(event_type="internal_note", visibility="internal", metadata={"action": "link_order", "previous_order_id", "previous_order_reference", "order_id", "order_reference"})` and `OperatorEvent(action="support_case_link_order")` with redacted reason and no customer PII.

### Search, Filter & Sort Parity

- Default sort matches legacy `-updated_at, -id` (`sort=updated_desc`).
- Default page size matches legacy `Paginator(qs, 25)` (`page_size=25`, max `50`).
- Invalid/non-matching case reference in `q` returns empty `items: []` with `total_count: 0` (exact parity with legacy `console.py`).
- Queue response omits thread bodies, internal notes, escalation rationales, and customer contact details to stay lightweight and prevent over-fetching.

## Incoming Links and Safe Deep-Link Preservation

- `/admin` overview card and sidebar link (`cases` section in `backend/apps/accounts/overview.py`, group `support`) resolve via `resolveConsoleHref("support", rollout_groups, "/admin/support", "/api/v1/staff/console/cases")`.
- Queue-to-detail navigation preserves safe GET params: `q`, `status`, `assignment`, `topic`, `escalated`, `priority`, `sort`, `page`, `page_size` on `/admin/support/detail?reference=SC-XXXXXXXX&...`.
- Detail-to-queue "Back to cases" link preserves the exact safe GET params on `/admin/support?...`.
- Sensitive params (`email`, `phone`, `token`, `grant_id`, `csrfmiddlewaretoken`, `password`, `secret`, `otp`, `totp`, `code`, `authorization`, `cookie`, `session`, `bb_session`, `next`, `redirect`, `return_to`) are scrubbed/ignored on URL generation and incoming URL cleanup.
  - `GET`/`HEAD` on `/api/v1/staff/console/cases` → `/admin/support` (allowlist: `q`, `status`, `assignment`, `topic`, `escalated`, `priority`, `sort`, `page`).
  - `GET`/`HEAD` on `/api/v1/staff/console/cases/detail` → `/admin/support/detail` (allowlist: `reference`).
  - `POST` requests to legacy console routes are **never** redirected or replayed.
  - `?legacy=1`, `?format=json`, `?format=csv`, and `Accept: application/json` bypass redirects.
- Outgoing fallback links on Next.js pages use full-page `<a href="...">` (no RSC prefetch):
  - Queue fallback: `/api/v1/staff/console/cases?legacy=1`
  - Detail fallback: `/api/v1/staff/console/cases/detail?reference=SC-XXXXXXXX&legacy=1`
  - Deferred refund requests: `/api/v1/staff/console/support-refunds?reference=SC-XXXXXXXX`

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console/cases` and `/api/v1/staff/console/cases/detail` serve legacy HTML (`200 text/html`), `/admin` links to legacy console, and `/admin/support` remains directly usable when authorized.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=support`): `GET`/`HEAD` HTML navigations redirect with `302`, safe query allowlist, `Cache-Control: private, no-store`, `Vary: Accept, Cookie`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: same-origin`; `POST` continues to hit legacy handlers directly.
- Revert by removing `support` from `DASHBOARD_ROLLOUT_GROUPS` (zero schema changes or data rollback required; both consoles read/write the same PostgreSQL tables).

## Acceptance Tests

- Django PostgreSQL + OpenAPI contract suite: `backend/apps/support/tests/test_case_queue_contract.py` (imports `SPEC` from `apps.catalog.tests.api.helpers`).
- Playwright end-to-end + responsive/RTL/dark/focus/touch + visual regression suite: `e2e/identity-case_queue.spec.ts`.
