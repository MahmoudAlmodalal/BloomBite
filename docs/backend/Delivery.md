# Delivery addresses and coverage

Apply the Django migrations before starting the clients. Use the same Django service for catalog and account requests. On Flutter Web, the same-origin proxy must forward `/api/v1/`, including cookies and CSRF headers.

## Pilot setup

1. In the staff console, open the restaurant and select **Delivery zones and fees**. Operations staff can configure a rectangular area using south, north, west and east coordinates in decimal degrees.
2. Assign a distinct priority within the restaurant. A point on an edge qualifies. The highest priority among matching active selections wins.
3. Enable the area and approve each allowed mode with a fixed fee, minimum subtotal and currency from `CATALOG_CURRENCIES`. Amounts use two decimal places.
4. In the restaurant workspace, an owner or manager selects one approved mode per area under **Delivery areas**. New areas start without a selection. Disabling an area or selected mode clears the selection. When service resumes, an owner or manager must choose an approved mode again.

## Finding a point

Manual coordinates and the adjustable pin grid work without location permission. Device location is requested only on an explicit action. A web client can supply its own map through the `DeliveryMap` context. Flutter supports a custom map builder on `DestinationScreen`.

Set `DELIVERY_ACCESS_FILE` to a UTF-8 JSON array of road-accessible drop-off points verified by the operator. Each pair contains latitude and longitude as decimal strings, for example `[["31.500000", "34.500000"]]`. A pin must lie within 100 metres of one of these points at confirmation and again when checking coverage. This tests proximity to known access points, without calculating a driving route. Keep this index separate from customer addresses. Missing or invalid data returns HTTP 503. Development and test settings default to [sample points](../../backend/scripts/sample_access.json), which are synthetic and unsuitable for production.

For searchable places, set `DELIVERY_PLACES_FILE` to the absolute path of a UTF-8 JSON file of approved public places. Keep customer addresses out of this index. A test file can contain the following example.

```json
[
  {"label":"Market, north entrance","latitude":"31.5","longitude":"34.42"},
  {"label":"Market, east entrance","latitude":"31.49","longitude":"34.43"}
]
```

Alternatively, set `DELIVERY_GEOCODER` to the Python import path of a callable accepting a query string and returning an iterable with those fields. Bound remote calls with a timeout. Raise `OSError` on provider failure. An unconfigured index or failed lookup returns HTTP 503. An empty result means the search ran and found no matches. Keep queries, coordinates, directions and request bodies out of telemetry.

## HTTP handoff

All paths below follow `/api/v1/`. Use the account transport, including CSRF for browser writes. Send JSON in POST bodies.

| Request | Behavior |
| --- | --- |
| POST `delivery/search` | Send `query`. Choose from `results` and review the point. |
| POST `delivery/confirm` | Send `address`, optional `instructions`, and string `latitude` and `longitude` with up to six decimal places. The returned `destination` includes a confirmation valid for 30 minutes. Changes require confirmation again. |
| GET or POST `account/addresses` | Customer access only. POST `action` of `create` or `update` with `name` and confirmed `destination`. Include `id` and `revision` for update, default or remove. The first saved address becomes the default. Removing it promotes the earliest remaining address. |
| POST `delivery/coverage` | Send `restaurant_id` and a confirmed temporary `destination`. |
| POST `account/coverage` | Send `restaurant_id`, `address_id` and `revision`. A stale reference requires reloading the address book. |
| GET or POST `workspace/delivery` | Supply the active owner or manager `grant_id`. To save, include `zone_id`, `revision` and `mode` of `platform`, `merchant` or an empty string to stop delivery in that area. |

Coverage evaluates current restaurant visibility, zone and mode settings. Only an eligible response carries `mode`, `fee`, `minimum_subtotal` and `currency`. Retry outages separately from changing an unsupported address.

Checkout lets customers choose a published restaurant explicitly because the sample cart has no restaurant ID. Changing an address leaves cart lines and the saved default intact. The preview total stays separate. Live quote issuance belongs to #11 and the accepted order snapshot belongs to #12.
