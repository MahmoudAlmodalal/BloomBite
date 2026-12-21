# Migration Parity Checklist — Ticket #142 (Search Orders, Timelines, and Case Reports)

Parent epic: **#121**
Rollout group: **`orders`** (`DASHBOARD_ROLLOUT_GROUPS=orders`, default **`off`**)
Legacy HTML retained until cutover **#163** (mutations remain in legacy console `POST /api/v1/staff/console/orders`).

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Console | Next.js Replacement / Deferral |
| --- | --- | --- |
| `backend/apps/accounts/templates/accounts/console_base.html` | Shared platform header, RTL/LTR/theme chrome, capability-gated navigation | `src/components/dashboard/admin-shell.tsx` (`#127`) consuming `GET /api/v1/staff/overview` |
| `backend/apps/orders/templates/orders/console_orders.html` | Operations order exceptions queue (`cases`, `overdue_orders`, `cancellation_requests`, `cash_orders`), reference links, embedded `case_report.html`, timeline links, plus `resolve_case`, `authorize_cash`, `cancel` POST forms | **Search/filter/queue/embedded case reports (read):** `/admin/orders` (`src/app/(dashboard)/admin/orders/page.tsx` + `orders-search.tsx`) consuming `GET /api/v1/staff/orders`. **Mutations (`resolve_case`, `authorize_cash`, `cancel`):** retained on `POST /api/v1/staff/console/orders` (explicit fallback link preserved; never redirected or replayed). |
| `backend/apps/orders/templates/orders/console_timeline.html` | Order summary header, lifecycle `OrderEvent` table (timestamp, event, from/to transition, actor email/id, role, reason), back link to orders (operations only), and embedded `DeliveryCase` reports with resolution & waiver details (operations only; omitted for support) | **Timeline & embedded case reports (read):** `/admin/orders?order_id=<uuid>` (preserving safe list filter query params) consuming `GET /api/v1/staff/order-timeline?order_id=<uuid>`. Back link restores the filtered `/admin/orders?...` list. |
| `backend/apps/orders/templates/orders/case_report.html` | Shared embedded private delivery case report fragment (`reason`, `reported_by.email`, `reported_at`, `details`, `cash_due`, `cash_offered`, or prepaid label) | Embedded JSON `StaffOrderCaseReport` objects rendered in **both** list context (operations only) and timeline context (operations only; omitted/`[]` for support). |
| `backend/apps/orders/console_views.py` | Legacy HTML handlers (`orders_console`, `order_timeline_console`) and helpers (`_queue_context`, `_cash_orders`, `_CANCELLATION_REQUEST_STATUSES`, `_parse_order_id`, `_perform_cancel`, `_authorize_cash`) | Extracted `display_restaurant_title(order, en)` reused by both `_order_timeline_dispatch` and `backend/apps/orders/order_search_api.py`. Both legacy `render_console` guards remain untouched (count = 2). |

## Roles, Workspaces, and Access Control

- **Search & Queue List (`GET /api/v1/staff/orders`):**
  - **Allowed:** Browser cookie session (`bb_session`) with active `platform` grant, `mfa_verified=True`, and `operations` capability (`grant.can_manage or grant.operations`).
  - **Denied:**
    - Anonymous, expired/revoked session, revoked grant, closed/unverified user, or mismatched `X-Identity-ID`: **`401 {"error": "unauthorized"}`**.
    - `support`-only, `finance`-only, unverified MFA platform session, native `Bearer` session, customer, restaurant, driver: **`403 {"error": "forbidden"}`**.
- **Order Timeline (`GET /api/v1/staff/order-timeline?order_id=<uuid>`):**
  - **Allowed (`operations` / `can_manage`):** `200` with `can_view_cases: true`, full order header (including `customer_email`), ordered `events`, and embedded `cases` (`DeliveryCase` reports with `reported_by`, `details`, `cash_due`, `cash_offered`, `decision`, `resolved_by`, `resolution_reason`, `waiver_amount`).
  - **Allowed (`support`-only):** `200` with `can_view_cases: false`, order header (`customer_email: null`, matching `console_timeline.html`), ordered `events`, and **`cases: []`**. Private case details remain strictly inaccessible even with a direct `order_id` reference.
  - **Denied:** Anonymous / revoked / mismatched `X-Identity-ID` -> **`401 {"error": "unauthorized"}`**; `finance`-only, unverified MFA, native `Bearer`, customer, restaurant, driver -> **`403 {"error": "forbidden"}`**.
- **Legacy Mutations Authorization (Unchanged, Retained in `console_views.py`):**
  - `cancel` and `authorize_cash` and `resolve_case` on `POST /api/v1/staff/console/orders` continue to require `console_denial(request, "operations")` (`require_scope("operations")` + CSRF + matching `grant_id`). Support, finance, unverified MFA, native `Bearer`, customer, restaurant, and driver sessions remain denied `403`.
  - No refund endpoints or behaviors are modified in `#142`.
- **Cache & Method Discipline:**
  - All JSON responses set **`Cache-Control: private, no-store`**.
  - Non-`GET` methods on `/api/v1/staff/orders` and `/api/v1/staff/order-timeline` return **`405 {"error": "method_not_allowed"}`**.
- **Flutter/native compatibility:** Existing `/auth/session`, `/account/orders*`, `/workspace/orders*`, `/delivery/*`, and native Bearer APIs are completely untouched.

## Reads, Filters, and Outputs

| Operation | Endpoint | Auth / Checks | Query Inputs | Outputs | Errors |
| --- | --- | --- | --- | --- | --- |
| Order search & queue | `GET /api/v1/staff/orders` | `console_denial(request, "operations")` | `q` (<=120 chars: ref, email, slug, restaurant name EN/AR, or exact UUID), `status` (`ORDER_STATUSES` or `""`), `payment_status` (`PAYMENT_STATUSES` or `""`), `queue` (`"" \| all \| exceptions \| overdue \| cancellation_requests \| cash_exceptions`), `has_case` (`"" \| yes \| no \| open`), `page` (`1..10000`, default `1`), `page_size` (`1..50`, default `20`); rejects unknown/duplicate params | `{ items, page, page_size, total_count, total_pages, has_next, has_previous, summary, filters, statuses, payment_statuses }`; each item includes reference, localized restaurant title, customer email, stages, total, timestamps, `latest_event` (actor/stage/timestamp), embedded `cases[]`, and `links` | `400` (`invalid_query`, `invalid_status`, `invalid_payment_status`, `invalid_queue`, `invalid_has_case`, `invalid_page`, `invalid_page_size`), `401`, `403`, `405` |
| Order timeline & cases | `GET /api/v1/staff/order-timeline` | `operations` OR `support` (`console_denial`) | `order_id` (required UUID; rejects unknown/duplicate params) | `{ order, can_view_cases, events[], cases[], links }`; `cases[]` strictly `[]` and `order.customer_email` strictly `null` when `can_view_cases=false` | `400` (`invalid_query`), `401`, `403`, `404` (`order_not_found`), `405` |

## Actions (Deferred — Never Redirected or Replayed)

- `resolve_case`, `authorize_cash`, and `cancel` remain exclusively on `POST /api/v1/staff/console/orders` (Django HTML console fallback with CSRF, `grant_id`, `select_for_update`, optimistic checks, and `OperatorEvent` audit logs).
- Any uncertain write remains on the legacy console where Django enforces atomic state checks (`409 conflict`) before retrying.

## Incoming Links, Safe Deep-Link Preservation

### Safe GET Context Preservation

- List filters (`q`, `status`, `payment_status`, `queue`, `has_case`, `page`, `page_size`) live in the `/admin/orders` URL query string.
- Opening an order timeline navigates to `/admin/orders?order_id=<uuid>&<safe_filter_params>` (query param for IDs, no dynamic UUID segment).
- Returning from the timeline ("Back to orders") drops `order_id` and preserves the exact filtered list state across reloads and deep links.
- Existing `resolveDashboardReturnTo` strips sensitive params (`email`, `token`, `grant_id`, `csrfmiddlewaretoken`, etc.) during `/sign-in` and MFA redirects while keeping safe GET filter params and `order_id`.

## Rollout Fallback Verification

- Default (`DASHBOARD_ROLLOUT_GROUPS=""`): `/api/v1/staff/console/orders` and `/api/v1/staff/console/orders/<uuid>/timeline` render legacy HTML (`200 text/html`), `/admin` links to `/api/v1/staff/console/orders`, and `/admin/orders` works directly when authorized.
- Enabled (`DASHBOARD_ROLLOUT_GROUPS=orders`): legacy `GET`/`HEAD` HTML navigations redirect (`302`, `private, no-store`) to `/admin/orders` or `/admin/orders?order_id=<uuid>`. `POST` writes (`resolve_case`, `authorize_cash`, `cancel`) are never redirected or replayed.
- Revert by removing `orders` from `DASHBOARD_ROLLOUT_GROUPS` (no DB migration or rollback required).

## Missing Parity / Deferred Items

- Inline `resolve_case`, `authorize_cash`, and `cancel` decision forms remain on the legacy console fallback (`/api/v1/staff/console/orders`) until dedicated write migration tickets.
- Finance order/payment timeline (`/api/v1/staff/console/finance-history`) remains separate and untouched.
- Refund flows and settlement consoles are untouched.

## Acceptance Tests & Provisioned Fixtures

- **OpenAPI + Django PostgreSQL contract suite:** `backend/apps/orders/tests/test_order_search_contract.py` (imports `SPEC` from `apps.catalog.tests.api.helpers` against merged spec; tests auth, scope, MFA, native Bearer, `X-Identity-ID`, `400`/`401`/`403`/`404`/`405`, orders with and without cases, open/closed cases, list & timeline parity, support privacy even with direct `order_id`, pagination, search & queue filters, `private, no-store`, legacy HTML regression guard).
- **Playwright E2E suite:** `e2e/identity-order_search.spec.ts`
    - `order_search-agent@example.test`: `platform` grant with `operations=True` (MFA enrolled on first run or existing key; language `en`/`ar`).
    - `order_search-restricted@example.test`: `platform` grant with `support=True` only (`operations=False`, `can_manage=False`).
    - Orders seeded: at least one order **with** an open/unresolved `DeliveryCase` containing private `details` (e.g. `"Private gate code 4821"`), and at least one order **without** a `DeliveryCase`, plus overdue / cancellation-request states for filter verification.
  - Verifies search/filter/paginate, open timeline preserving safe GET context, return to filtered list, reload persistence, embedded case reports for agent, restricted view denied on list and private case details absent even with direct `?order_id=<uuid>`, AR/EN + light/dark + 390/768/1440 zero horizontal overflow, keyboard focus, touch targets, visual regression snapshots, loading/empty/denied/retry states, and bounded fetches without duplicates.
