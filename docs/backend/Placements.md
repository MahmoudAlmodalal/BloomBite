# Home Placements API (BB-11.4 / #64)

Curated home screen placements let authorized platform editors select and order published restaurants and dishes for customers on Next.js and Flutter.

## Model

`apps.catalog.models.placements.HomePlacement` (table `home_placements`):

- `id`: UUID primary key
- `target_type`: `"restaurant"` or `"product"` (`placement_target_type` check constraint)
- `target_id`: UUID of the target `Restaurant` or `MenuItem`
- `sort_order`: non-negative integer (`ordering = ["sort_order", "id"]`)
- Unique constraint on `(target_type, target_id)` (`placement_unique_target`)

Migration: `apps.catalog.migrations.0011_placements` (depends on `catalog.0010_categories`).

## Endpoints

### `GET /api/v1/discovery/featured` (Public)

Uses `CatalogView` (`Cache-Control: no-store`, JSON errors with `request_id`).

Query parameters:

- `latitude` and `longitude`: optional pair of decimal coordinates (`[-90, 90]`, `[-180, 180]`, up to 6 fractional digits). Passing only one or invalid values returns `400 invalid_location`.
- `limit`: optional positive integer `1..50` (default `20`). Invalid values return `400 invalid_limit`.

Behavior:

- Resolves `HomePlacement` rows in `(sort_order, id)` order using `resolve_targets`.
- Preserves editor ordering.
- Omits hidden, suspended, deleted, or unserviceable targets without fixture fallback.
- Returns `{"items": [...]}` containing standard #61 discovery target dicts only.
- Does not fabricate ratings, order counts, offers, or delivery estimates.

### `GET /api/v1/discovery/placements` (Platform Operations)

Requires `@endpoint(access="platform")`, MFA-verified session, and `operations` (or `can_manage`) scope with matching `grant_id` query parameter.

Returns all placements (including currently hidden targets) in `(sort_order, id)` order:

```json
{
  "items": [
    {"id": "...", "target_type": "restaurant", "target_id": "...", "sort_order": 0}
  ]
}
```

### `POST /api/v1/discovery/placements` (Platform Operations)

Requires platform MFA-verified session, CSRF (for cookie sessions), `grant_id`, and `operations` scope.

Request JSON:

- `grant_id`: active platform grant ID
- `target_type`: `"restaurant"` or `"product"`
- `target_id`: UUID of an existing `Restaurant` or `MenuItem`
- `sort_order`: optional non-negative integer (defaults to `max + 10`)

Errors: `400 invalid_target_type` / `invalid_target_id` / `invalid_sort_order`, `401 unauthorized`, `403 forbidden`, `404 target_not_found`, `409 already_placed`.

Returns `201` with the created placement. Records `placement_add` in `OperatorEvent`.

### `POST /api/v1/discovery/placements/order` (Platform Operations)

Requires platform MFA-verified session, CSRF (for cookie sessions), `grant_id`, and `operations` scope.

Request JSON:

- `grant_id`: active platform grant ID
- `ids`: non-empty list of unique placement UUIDs in the desired order

Errors: `400 invalid_order`, `401 unauthorized`, `403 forbidden`, `404 placement_not_found`.

Updates `sort_order` sequentially (`0, 1, 2, ...`) in a transaction, records `placement_order`, and returns `200 {"items": [...]}`.

### `POST /api/v1/discovery/placements/remove` (Platform Operations)

Include the placement UUID as `placement_id` in the request body.

Requires platform MFA-verified session, CSRF (for cookie sessions), `grant_id` in JSON body, and `operations` scope.

Errors: `401 unauthorized`, `403 forbidden`, `404 placement_not_found`.

Deletes the placement, records `placement_remove`, and returns `200 {"ok": true}`.
