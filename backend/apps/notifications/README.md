# Notifications Contract (`apps.notifications`)

Durable, fail-safe, private customer inbox backed by PostgreSQL (`NotificationEvent` outbox + `InboxEntry`).
Routes are mounted by `backend/config/urls.py` under `/api/v1/`.

## HTTP API (Customer-scoped, Next proxy-compatible)

All routes use `Cache-Control: private, no-store` (via `apps.accounts.core.endpoint`).
- Web clients use the `bb_session` cookie; `POST` requires CSRF token (`X-CSRFToken`).
- Native (Flutter) clients use `Authorization: Bearer <token>`.
- Guest / revoked / closed / inactive sessions return `401 {"error": "unauthorized"}`.
- Non-customer grants (driver, restaurant, platform) return `403 {"error": "forbidden"}`.

### `GET /api/v1/account/inbox`

Query parameters (no unknown or repeated parameters):
- `locale` (optional): `"en"` or `"ar"`. Defaults to the user's saved `language` (`"en"` or `"ar"`, fallback `"ar"`). Invalid value returns `400 {"error": "invalid_locale"}`.
- `filter` (optional): `"all"` (default) or `"unread"`. Invalid value returns `400 {"error": "invalid_filter"}`.
- Unknown or repeated query parameter returns `400 {"error": "invalid"}`.

Response `200`:
```json
{
  "entries": [
    {
      "id": "uuid",
      "kind": "order_accepted",
      "message": "Order BB-1234ABCD was accepted by Alpha Kitchen. Estimated prep time: 25 min.",
      "order_id": "uuid or null",
      "case_reference": "string or null",
      "read": false,
      "created_at": "2026-12-20T10:44:05.123456+00:00"
    }
  ]
}
```
- Strictly scoped to `request.identity` (never returns another account's entries).
- Ordered newest-first (`-created_at`, `-id`).
- Before reading, retries due previously attempted pending events (`status="pending"`, `attempts >= 1`, `next_attempt_at <= now`) for this customer inside a fail-safe path so reconnecting clients see missed entries without blocking reads or releasing deferred events early.

### `POST /api/v1/account/inbox/read`

Query parameters are forbidden (`400 {"error": "invalid"}`).

Request body (JSON):
```json
{ "id": "<entry-uuid>" }
```
- Body must contain only `id` as a valid UUID string; otherwise `400 {"error": "invalid"}`.
- If the entry does not exist or belongs to another account: `404 {"error": "not_found"}`.
- Idempotent: preserves the initial `read_at` timestamp on repeated calls.

Response `200`:
```json
{ "id": "<entry-uuid>", "read": true }
```

## Built-in Notification Kinds (`#102`)

Hooked via `post_save` on `orders.OrderEvent` (registered in `NotificationsConfig.ready()`):
- `order_accepted` (from `OrderEvent.event_type == "accepted"`, `event_key = "order:<order_id>:accepted"`)
  - EN: `Order <ref> was accepted by <restaurant_name_en>.` (+ ` Estimated prep time: <prep> min.` when present)
  - AR: `تم قبول الطلب <ref> من <restaurant_name_ar>.` (+ ` وقت التحضير المتوقع: <prep> دقيقة.` when present)
- `order_rejected` (from `OrderEvent.event_type == "rejected"`, `event_key = "order:<order_id>:rejected"`)
  - EN: `Order <ref> was rejected by <restaurant_name_en>.` (+ ` Reason: <reason>` when present)
  - AR: `تم رفض الطلب <ref> من <restaurant_name_ar>.` (+ ` السبب: <reason>` when present)

Messages omit sensitive data (no addresses, phone numbers, emails, payment details, or delivery/pickup codes).

## Durability, Idempotency & Fail-Safe Delivery

- `NotificationEvent` is written inside a savepoint in the order transaction so:
  - Rolled-back order transitions produce no `NotificationEvent` and no `InboxEntry`.
  - Enqueue failures are logged and never abort or reverse the order transaction.
  - Unique `event_key` prevents duplicate events on replay or duplicate `OrderEvent` emission.
- Delivery runs in `transaction.on_commit` (after order commit) so delivery failures never reverse the order change.
- `InboxEntry.event` is a `OneToOneField` to `NotificationEvent`, guaranteeing at most one inbox entry per event under concurrent delivery or replay.
- Failed deliveries increment `attempts`, record a sanitized `last_error`, and schedule `next_attempt_at` with exponential backoff (`min(30 * 2^(attempts - 1), 3600)` seconds). After `MAX_ATTEMPTS` (default `5`), `status` becomes `"failed"` (still retryable with `--include-failed`).
- `InboxEntry.created_at` preserves `NotificationEvent.created_at` so delayed deliveries keep event chronology.

## Management Command

```bash
python manage.py deliver_notifications [--limit 100] [--include-failed] [--include-deferred]
```
Retries due `NotificationEvent` rows safely using `select_for_update(skip_locked=True)`. Exits non-zero (`CommandError`) if any event in the batch fails delivery.

## Extension Points for `#103`, `#104`, `#105`, `#112`

Import from `apps.notifications.registry` and `apps.notifications.services`:

```python
from apps.notifications.registry import EventSpec, register_kind, register_order_event_handler
from apps.notifications.services import enqueue_event

# 1. Register a localized message renderer: (payload: dict) -> (message_en, message_ar)
register_kind("order_ready", lambda payload: (
    f"Order {payload['order_reference']} is ready.",
    f"الطلب {payload['order_reference']} جاهز.",
))

# 2a. Optionally attach to orders.OrderEvent post_save
register_order_event_handler("stage_ready", lambda order_event: EventSpec(
    event_key=f"order:{order_event.order_id}:ready",
    recipient_id=order_event.order.customer_id,
    kind="order_ready",
    order_id=order_event.order_id,
    payload={"order_reference": order_event.order.reference},
))

# 2b. Or enqueue directly for non-OrderEvent domains (e.g. support cases with case_reference)
enqueue_event(
    event_key=f"support_case:{case_id}:reply:{reply_id}",
    recipient_id=customer_id,
    kind="case_updated",
    order_id=None,
    case_reference=case_reference,
    payload={"case_reference": case_reference},
)
```

Optional Django settings:
- `NOTIFICATIONS_MAX_ATTEMPTS` (int, default `5`)
- `NOTIFICATIONS_RETRY_BASE_SECONDS` (int, default `30`)
