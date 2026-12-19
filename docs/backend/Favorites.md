# Synchronized Favorites (`BB-11.6`)

Private, customer-scoped synchronized favorites for restaurants and dishes (`product` items) across Next.js and Flutter.

## Data Model

`apps.accounts.models.favorites.Favorite` (migration `0006_favorites`, depends on `0005_savedaddress`):

- `owner`: `ForeignKey(User, on_delete=models.CASCADE, related_name="favorites")`
- `target_type`: `"restaurant"` or `"product"` (`CheckConstraint: valid_favorite_target_type`)
- `target_id`: `UUIDField` (no FK to catalog tables so removed/hidden records remain removable)
- `created_at`: `DateTimeField(auto_now_add=True)`
- `UniqueConstraint(fields=["owner", "target_type", "target_id"], name="unique_account_favorite")` for idempotent deduplication
- `Index(fields=["owner", "created_at", "id"], name="favorite_owner_order")`

## API Contract

Mounted at `/api/v1/account/favorites` via `apps.accounts.favorites.urlpatterns`.

- Auth: `@endpoint(method=("GET", "POST"), access="customer")` with active customer `LoginSession` and grant check, CSRF protection for cookie sessions, bearer auth for native sessions, and `Cache-Control: no-store`.
- `GET /api/v1/account/favorites[?latitude=<dec>&longitude=<dec>]`:
  - `latitude` and `longitude` must both be provided or neither (validated decimal ranges `[-90, 90]` and `[-180, 180]`).
  - Resolves saved `(target_type, target_id)` keys through `apps.catalog.selectors.listings.resolve_targets(keys, latitude=lat, longitude=lon)`.
  - Hidden, deleted, or unserviceable targets return `available: false` and `target: null` with **no** restricted fields exposed.
- `POST /api/v1/account/favorites`:
  - Body: `{"action": "save" | "remove", "target_type": "restaurant" | "product", "target_id": "<uuid>"}`.
  - `save`: idempotent if already saved; otherwise verifies visibility via `resolve_targets(...)` and returns `404 {"error": "not_found"}` for hidden/unknown targets.
  - `remove`: deletes the owner's row regardless of current availability; idempotent if absent.
  - Returns `200 {"favorites": [...]}` with the same shape as `GET`.

## Response Shape

```json
{
  "favorites": [
    {
      "target_type": "restaurant",
      "target_id": "11111111-1111-4111-8111-111111111111",
      "available": true,
      "target": { "...standard #61 discovery target dict..." },
      "created_at": "2026-12-19T12:00:00+00:00"
    },
    {
      "target_type": "product",
      "target_id": "22222222-2222-4222-8222-222222222222",
      "available": false,
      "target": null,
      "created_at": "2026-12-19T11:00:00+00:00"
    }
  ]
}
```
