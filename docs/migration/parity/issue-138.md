# Migration Parity Checklist — Ticket #138 (Restaurant Workspace Menu & Service Operations)

Parent epic: **#121**
Route: **`/workspace/menu`** (`src/app/(dashboard)/workspace/menu/`)
Legacy surface retained in Account (`/account`, `/en/account`, `/ar/dark/account`, `/en/dark/account`) until cutover **#163**.
No new backend endpoints, schema changes, or OpenAPI contract edits are introduced in this ticket.

## Legacy Surface Mapped

| Legacy Artifact | Role in Legacy Account View | Next.js Replacement / Reuse |
| --- | --- | --- |
| `src/components/identity/workspaces.tsx` | Mounts `MenuEditor` (`owner`/`manager`) and `Operations` (`owner`/`manager`/`kitchen`) alongside `RestaurantWorkspace`, `DispatchQueue`, `KitchenQueue`, `OwnerReviews`, and `Finance` | Reused directly inside `/workspace/menu` (`src/app/(dashboard)/workspace/menu/workspace-menu.tsx`) under `WorkspaceShell` (`useWorkspaceShell()`) |
| `src/components/identity/menu-editor.tsx` | Draft loading, bilingual editing, section/dish reordering, hide/show & archive/restore, option groups/choices (`menu-choices.tsx`), private dish photo upload, AR/EN preview, save & publish | Reused unchanged via `session` and `scope` (`activeGrant`) keyed by `${session.id}:${scope.id}:${scope.member_role}` |
| `src/components/identity/operations.tsx` | `Pause` (`owner`), `Hours` (`owner`), and `KitchenStock` (`owner`/`manager`/`kitchen`) | Reused unchanged; `KitchenStock` remounts on `publishedRevision` scoped to the active restaurant grant while preserving unsaved `Hours` edits |
| `src/components/identity/restaurant.tsx` (`useWorkspaceData`) | Scoped GET reads for `stock`, `hours`, `pause` with loading, retry, and `401`/`403` sign-in redirect | Reused unchanged (stale response guarded via `current` flag) |
| `src/components/identity/action.tsx` (`useAction`) | Single-flight POST wrapper (`busy` guard, `401`/`forbidden` redirect, `409` conflict banner with link to open current version, Arabic/English messages) | Reused unchanged; never automatically replays or retries writes |

## Roles, Workspaces, and Access Control (Django Source of Truth)

| Capability | Endpoint | Django Check | `owner` | `manager` | `kitchen` | `driver` / `customer` / `platform` |
| --- | --- | --- | :---: | :---: | :---: | :---: |
| Load/save menu draft & options | `GET/POST /api/v1/workspace/menu` | `access="restaurant"`, `require_scope("manager")` | Allowed | Allowed | `403` | `403` |
| Publish menu draft | `POST /api/v1/workspace/menu/publish` | `access="restaurant"`, `require_scope("manager")` | Allowed | Allowed | `403` | `403` |
| Upload/preview draft dish photo | `GET/POST /api/v1/workspace/menu/photo` | `access="restaurant"`, `require_scope("manager")` | Allowed | Allowed | `403` | `403` |
| Read/toggle published dish stock | `GET/POST /api/v1/workspace/stock` | `access="restaurant"`, `require_scope("kitchen")` | Allowed | Allowed | Allowed | `403` |
| Read/update opening hours | `GET/POST /api/v1/workspace/hours` | `access="restaurant"`, `require_scope("owner")` | Allowed | `403` | `403` | `403` |
| Read/toggle ordering pause | `GET/POST /api/v1/workspace/pause` | `access="restaurant"`, `require_scope("owner")` | Allowed | `403` | `403` | `403` |

> **RBAC note vs. issue summary:** The issue summary mentions managers reusing hours and temporary pauses, whereas existing Django endpoints (`backend/apps/accounts/operations.py`) strictly enforce `require_scope(request, "owner")` for both `workspace/hours` and `workspace/pause` (returning `403` for `manager` and `kitchen`). Per project rules ("Keep decisions in Django", no schema/contract changes to shared files), `/workspace/menu` keeps `Hours` and `Pause` gated to `owner` only and documents this constraint in the UI. Expanding hours/pause to `manager` requires a separate backend authorization & contract ticket.

- **Unauthenticated / expired / revoked session or inactive grant:** `401 {"error": "unauthorized"}` -> redirects to `/sign-in?returnTo=/workspace/menu` without replaying writes.
- **Revoked or mismatched `grant_id` during edit/save:** `403 {"error": "forbidden"}` (from `require_scope`) -> `useAction` / `useWorkspaceData` clears device state via `replaceSession("/sign-in")` and stops.
- **Mismatched `X-Identity-ID`:** `401 {"error": "unauthorized"}`.
- **Missing or invalid CSRF token on cookie session `POST`:** `403` from Django `csrf_protect`.
- **Platform MFA:** Platform grants (verified or unverified) are denied `403` on restaurant endpoints and denied by `WorkspaceShell` / `/workspace/menu` access gate.
- **Caching:** All responses carry `Cache-Control: private, no-store` through Django `@never_cache` and the same-origin proxy `src/app/api/v1/[...path]/route.ts`.
- **Flutter/native compatibility:** Zero backend, schema, or OpenAPI changes. Existing customer, restaurant, driver, and native APIs are untouched.

## Reads, Actions, Filters, and Outputs

| Operation | Endpoint | Inputs | Outputs | Errors / Recovery |
| --- | --- | --- | --- | --- |
| Draft read | `GET /api/v1/workspace/menu?grant_id=<id>` | Query `grant_id` (loaded on demand via **Edit menu** button) | `{ revision, sections }` | `400`, `401`, `403`, `405` |
| Draft save | `POST /api/v1/workspace/menu` | JSON `{ grant_id, revision, sections }` + `X-CSRFToken` + `X-Identity-ID` | `{ revision, sections }` | `400`, `401`, `403`, `409` (`retry` / `stale_revision`) |
| Menu publish | `POST /api/v1/workspace/menu/publish` | JSON `{ grant_id, revision }` + `X-CSRFToken` + `X-Identity-ID` | `{ revision, sections }` | `400`, `401`, `403` (draft/suspended), `409` |
| Draft photo | `GET/POST /api/v1/workspace/menu/photo` | `GET`: `grant_id`, `item_id`; `POST`: multipart `grant_id`, `revision`, `item_id`, `photo` | JPEG bytes / updated draft | `400`, `401`, `403`, `404`, `409`, `413`, `503` |
| Stock read/toggle | `GET/POST /api/v1/workspace/stock` | `GET`: `grant_id`; `POST`: `{ grant_id, item_id, in_stock }` | `{ items: [{ id, name, in_stock }] }` | `400`, `401`, `403`, `404`, `409` |
| Hours read/save | `GET/POST /api/v1/workspace/hours` | `GET`: `grant_id`; `POST`: `{ grant_id, revision, timezone, weekly, exceptions }` | `{ revision, timezone, weekly, exceptions }` | `400`, `401`, `403`, `409` |
| Pause read/toggle | `GET/POST /api/v1/workspace/pause` | `GET`: `grant_id`; `POST`: `{ grant_id, paused }` | `{ paused }` | `400`, `401`, `403`, `409` |

- **Filters:** None (menu editor, hours, pause, and stock operate on the active restaurant's full scope).
- **Bounded requests on mount:**
  - `WorkspaceShell`: 1× `GET /api/v1/auth/session`, 1× `GET /api/v1/workspace?grant_id=<id>`.
  - `owner`: 1× `pause`, 1× `hours`, 1× `stock` (menu draft fetched only on **Edit menu** click).
  - `manager`: 1× `stock` (menu draft fetched only on **Edit menu** click; zero `pause`/`hours` calls).
  - `kitchen`: 1× `stock` (zero `menu`/`pause`/`hours` calls).
  - `driver` / denied role: zero `menu`/`stock`/`pause`/`hours` calls.

## Incoming Links, Navigation, and Rollout Fallback

- Coordinator wires `WorkspaceShell` sidebar navigation link `href="/workspace/menu"` for restaurant `owner`, `manager`, and `kitchen` grants (not `driver` or `platform`).
- `/workspace/menu` preserves team and owner navigation with:
  - `<Link href="/workspace">` back to Workspace overview.
  - `<a href={accountHref}>` to Account (preserving `returnTo=/workspace/menu` via `resolveDashboardReturnTo` and preferred locale/theme root) where team, delivery areas, profile, reviews, dispatch, and kitchen order queues remain available.
- Deep links to `/workspace/menu` survive `/sign-in?returnTo=%2Fworkspace%2Fmenu` via `resolveDashboardReturnTo` without static `/en`/`/dark` prefixes or sensitive parameters.
- Writes are never redirected or replayed across rollout toggles or auth expiry.
- **Fallback:** Removing the shell link reverts navigation to the existing Account restaurant tools; no DB rollback or flag change is required.

## Grant Switching & Unsaved State Isolation

- `WorkspaceShell` aborts in-flight shell requests and transitions to `phase = "loading"` immediately on `switchWorkspace`, unmounting `/workspace/menu` children.
- `/workspace/menu` additionally keys `<MenuEditor key={...} />` and `<Operations key={...} />` by `${session.id}:${scope.id}:${scope.member_role}` and scopes `publishedRevision` to that exact key via a ref guard so late callbacks from a previous grant can never leak into a newly selected restaurant.
- `Account` remains linked for team/owner tasks, and `MenuEditor` / `Operations` preserve existing edit/preview/photo/stock/hours/pause behavior.

## States, Accessibility, Localization, and Responsive Coverage

- Uses `DashboardShell`, `LoadingState`, `AccessDeniedState`, `NoticeBanner`, `StatusBadge`, and `figma-tokens.css` custom properties with logical CSS properties (`inline-size`, `padding-inline`, `padding-block`, `border-block-start`, `border-inline-start`).
- Supports Arabic (`dir="rtl"`) and English (`dir="ltr"`) in both light and dark themes at 390px (phone), 768px (tablet), and 1440px (desktop).
- Scoped wrapper CSS enforces `min-block-size: var(--bb-size-touchtarget)` touch targets, visible `:focus-visible` outlines, wrapped flex rows, and `min-inline-size: 0` to prevent horizontal overflow on narrow viewports.
- Covers loading, empty (`No published dishes.` / empty menu sections), denied (`403` for `driver` or mismatched scope), conflict (`409` with link to current version), and retry states.

## Acceptance Tests

- **Existing catalog HTTP & OpenAPI tests:** `backend/apps/catalog/tests/api/test_workspace_menu.py`, `test_operations.py`, `test_hours.py`, `test_pause.py`, `test_photos.py`.
- **New accounts security test:** `backend/apps/accounts/tests/test_workspace_menu.py` (`enforce_csrf_checks=True`, scope, MFA/platform/driver/customer denial, revoked grant mid-edit, `X-Identity-ID` mismatch, `Cache-Control: private, no-store`).
- **New Playwright E2E spec:** `e2e/identity-workspace-menu.spec.ts` (real links via `/workspace`, owner/manager menu & option publish verified through customer menu & checkout after reload, kitchen stock-only flow verified through customer menu & checkout after reload, owner pause/resume verified through customer menu/checkout after reload, manager denied hours/pause UI, driver denied `403`, switching restaurants mid-edit clears unsaved draft, losing grant before save redirects without replay, team/owner navigation preserved, bounded requests, AR/EN + light/dark + 390/768/1440 overflow & keyboard focus checks).
- **Remaining integration (coordinator):**
  - Wire `/workspace/menu` navigation link inside `src/components/dashboard/workspace-shell.tsx` for restaurant `owner`, `manager`, and `kitchen`.
  - Run `tsc`, `next build`, Playwright visual baselines/suite (`e2e/identity-workspace-menu.spec.ts` and existing `identity-menu*.spec.ts`), and isolated PostgreSQL pytest (`backend/apps/accounts/tests/test_workspace_menu.py`).
  - Confirm whether product wants `workspace/hours` and `workspace/pause` opened to `manager` in a follow-up backend/OpenAPI ticket.
