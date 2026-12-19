# Menu publishing and kitchen controls

Apply catalog migrations through 0009 with `uv run --locked python manage.py migrate` in `backend/`. Existing menus keep their UUIDs and published values. Until an owner configures hours, service is open all day. Nothing in this workflow places an order.

## Edit and publish

1. Sign in on the web and select a restaurant in Account. An owner or manager can open **Edit menu**. The server checks the active membership on every request.
2. Add sections and dishes or expand an existing dish. Enter Arabic and English names and dish descriptions. Use two decimal places and a currency enabled in `CATALOG_CURRENCIES`. New dishes and sections receive permanent UUIDs on save. Move controls set the order within each list.
3. Add groups such as size, crust or extras. Set the minimum to zero for optional choices. The maximum must be at least one and cannot exceed the number of choices. A required group needs enough available choices to meet the minimum. Each dish supports 20 groups of 40 choices each. Adjustments are nonnegative and capped at 999999.99 in the dish currency.
4. Save the draft before uploading a photo. Switch between the English and Arabic previews. Hidden dishes stay hidden when you restore a section. Archiving retains its contents and identifiers.
5. **Publish menu** applies the entire saved revision in one transaction. Only an approved, unsuspended restaurant may publish. Both translations must be complete. If another editor saved first, copy your changes and reopen the current version before retrying. The previous publication stays visible after any failed save or publication.

The platform console can suspend or unpublish the whole listing with an audited reason. See [Onboarding](Onboarding.md). Publishing a menu does not restore a listing. Published menu changes and kitchen actions enter the staff audit history.

## Photos

Set `CATALOG_MEDIA_ORIGIN` to the approved HTTPS origin of the catalog without a path or trailing slash. For example, use `https://catalog.example.org` when that host serves the Django API. A missing production origin disables uploads. Development and tests use `https://localhost` by default. Both clients resolve catalog photo paths through their configured catalog service, which also supports local HTTP development.

Upload one static JPEG, PNG or WebP of at most 5 MiB and 12 million pixels. The server checks the declared type against the decoded format and stores a metadata-free JPEG up to 768 pixels on its longest edge. Clients cannot supply arbitrary image links. Back up the database with its image data. Replacing a photo creates a new identifier. The previous image remains public until publication. The public photo route checks listing, section, dish and current photo visibility on every request.

## Kitchen and owner controls

Kitchen, manager and owner members can mark a published dish sold out or restore it. Owners can pause and resume intake or set a schedule in an IANA time zone such as `Asia/Hebron`. These actions take effect on fresh reads independently of drafts.

Each weekday has one service window, all-day service or closure. The start is inclusive and the end exclusive. An earlier end time carries service into the following day. A dated exception overrides the entire local date, including service carried in from the previous night. For example, Monday 18:00 to 02:00 includes Tuesday 01:59 unless Tuesday has an exception. Resuming removes only the pause. A closed or sold-out dish remains unavailable.

## HTTP interfaces

Paths are relative to `/api/v1/`. Use the [session and CSRF rules](Identity.md) for workspace requests. Supply `grant_id` in the GET query or POST body. All reads bypass caches.

| Path | Contract |
| --- | --- |
| `workspace/menu` | GET the draft or POST its `revision` and complete ordered `sections`. Send null IDs for new entries. Only the photo endpoint can change `image_url`. |
| `workspace/menu/publish` | POST the saved `revision`. A concurrent save or publication returns 409. |
| `workspace/menu/photo` | GET with `item_id` for the private preview. POST multipart `item_id`, `revision` and `photo` to advance the draft. |
| `workspace/stock` | GET the stock list or POST `item_id` and boolean `in_stock`. |
| `workspace/hours` | GET or POST `revision`, `timezone`, seven `weekly` windows starting Monday and an `exceptions` map keyed by ISO date. Use null for closed, or `start` and `end` in HH:MM. Two midnight values mean all day. |
| `workspace/pause` | GET or POST boolean `paused`. |
| `restaurants/{restaurant_id}/availability` | Anonymous GET returns `open`, `paused` and visible sold-out item IDs. |
| `restaurants/{restaurant_id}/products/{item_id}` | Anonymous GET returns the published dish, option groups, availability and an opaque revision derived from the response values. |
| `restaurants/{restaurant_id}/products/{item_id}/calculate` | POST a quantity from 1 through 99 and a list of `selections` with `group_id` and `choice_id`. The server checks selection rules and returns the exact amount and currency. This is a price preview. It does not reserve stock or issue a checkout quote. |

The anonymous v1 list and slug menu still have the original shape. See the [OpenAPI contract](openapi.yaml) for public schemas. Both clients calculate totals in minor units. Keep purchase actions disabled pending the live cart.

## Cross-client verification

After the normal backend setup, run `flutter pub get` in `mobile/` and `npm run build` at the repository root. With Flutter on PATH and local PostgreSQL running, run the following from the root.

```sh
BB_LIVE_FLUTTER=1 npx playwright test -c playwright.identity.config.ts e2e/identity-menu.spec.ts e2e/identity-photo.spec.ts
```

The browser suite creates a disposable database. Flutter reopens the live menu at successive publication steps. The checks cover the original 49.00 ILS price while a draft is private, the published 51.25 price, unchanged Arabic text, a second restaurant, section order, visibility, options and the uploaded photo. Run the complete sequence together so each checkpoint sees the previous edits.
