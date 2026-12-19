# Platform-Managed Categories (BB-11.3)

## Models

Defined in `backend/apps/catalog/models/categories.py` with migration `backend/apps/catalog/migrations/0010_categories.py` (depends on `0009_orderingpause`):

- `MarketplaceCategory` (`marketplace_categories`): `id` (UUID), `slug` (unique, slug-validated), `name_ar`, `name_en`, `sort_order`, `image_url`, timestamps. Ordered by `(sort_order, id)`.
- `CategoryAssignment` (`marketplace_category_assignments`): `id` (UUID), `category` (FK cascade), `target_type` (`restaurant` | `product`), `target_id` (UUID), `sort_order`, `created_at`. Unique per `(category, target_type, target_id)`, ordered by `(sort_order, id)`.

## Public Endpoint

Defined in `backend/apps/catalog/views/categories.py` (`urlpatterns` exported for inclusion at `/api/v1/`):

- `GET /api/v1/discovery/categories`
  - Optional query params: `latitude` and `longitude` (both required together, validated via `apps.catalog.selectors.discovery.coordinate`), optional `slug`.
  - Resolves all assigned `(target_type, target_id)` keys in one batched call to `apps.catalog.selectors.listings.resolve_targets(keys, latitude=..., longitude=...)`.
  - Preserves category `sort_order` and assignment `sort_order`.
  - Omits any category with no visible/serviceable listings.
  - When `?slug=<slug>` is supplied and missing or empty for the selected location, returns `404` (`category_not_found`).
  - Returns `{"items": [{id, slug, name: {ar, en}, image_url, sort_order, item_count, items: [...]}]}` with `Cache-Control: no-store`.

## Platform Editor Endpoints

Protected by `@core.endpoint(..., access="platform")`, `core.require_scope(request, "operations")`, CSRF, and audited via `apps.accounts.audit.record`. All mutation endpoints accept JSON bodies (no URL kwargs because `core.endpoint` passes only `request`):

- `GET /api/v1/platform/categories` — list all categories (including empty ones) with raw assignments.
- `POST /api/v1/platform/categories` — create category (`slug`, `name_ar`, `name_en`, optional `sort_order`, `image_url`).
- `POST /api/v1/platform/categories/update` — update category (`category_id`, plus any editable fields).
- `POST /api/v1/platform/categories/delete` — delete category (`category_id`).
- `POST /api/v1/platform/categories/order` — reorder categories (`ids`: ordered list of category UUIDs).
- `POST /api/v1/platform/categories/assignments` — assign listing (`category_id`, `target_type`, `target_id`, optional `sort_order`).
- `POST /api/v1/platform/categories/assignments/remove` — remove assignment (`category_id`, `target_type`, `target_id`).
- `POST /api/v1/platform/categories/assignments/move` — reassign listing between categories (`from_category_id`, `to_category_id`, `target_type`, `target_id`, optional `sort_order`).
- `POST /api/v1/platform/categories/assignments/order` — reorder assignments within a category (`category_id`, `assignment_ids`).
