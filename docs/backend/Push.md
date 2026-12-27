# Push Alerts Contract (`apps.push`)

Optional, fail-safe push alerts backed by PostgreSQL (`PushPreference`, `PushDevice`, `PushDelivery`) and wired to committed `apps.notifications.InboxEntry` creation. The customer inbox (`apps.notifications`) remains the source of truth if push is unavailable, denied, opted out, or failing.

Routes are mounted by `backend/config/urls.py` under `/api/v1/` (lowercase letters and hyphens only, query/body IDs per the Next proxy in `src/app/api/v1/[...path]/route.ts`).

## Channel & Approval Gate

- Only `DJANGO_ENV=development` or `test` enables the in-process test channel. Staging, production and unknown environments disable simulated delivery.
- Deployed preference and device responses retain `channel: "test"` as the implementation name for client compatibility and add `delivery_enabled: false`. A stored permission may be granted while `device.active` is false. Customers can review preferences, revoke registrations and use their inbox. The test and open endpoints return HTTP 404 to authenticated customers with valid requests.
- Deployed inbox writes skip the push queue. Workers cancel eligible attempts left over from local testing with `last_error="channel_disabled"`. No simulated receipt or opening timestamp is created. Preserve existing test records as historical data and exclude them from delivery metrics.
- `credentials_approved` and `consent_approved` remain `false` until live APNs/FCM/WebPush credentials and promotional consent text are approved.
- No external push provider requests are issued by this app.

## HTTP API (Customer-scoped)

All endpoints use `apps.accounts.core.endpoint(access="customer")`, return `Cache-Control: private, no-store`, and re-verify `require_active_customer(request)` inside `transaction.atomic()`.
- Web clients authenticate with `bb_session` cookie; `POST` requires `X-CSRFToken`.
- Native clients authenticate with `Authorization: Bearer <token>`.
- Guest / revoked / closed / inactive sessions return `401 {"error": "unauthorized"}`.
- Non-customer grants return `403 {"error": "forbidden"}`.
- Query parameters are forbidden (`400 {"error": "invalid"}`) on all endpoints below.

### `GET /api/v1/account/push/preferences`

Returns the account's push preferences (persisted across sessions) and the current session's registered device state (`null` if none registered for this session):

```json
{
  "operational_enabled": true,
  "promotional_enabled": false,
  "promotional_opted_in_at": null,
  "channel": "test",
  "credentials_approved": false,
  "consent_approved": false,
  "device": {
    "platform": "web",
    "permission_state": "granted",
    "locale": "en",
    "active": true
  }
}
```

### `POST /api/v1/account/push/preferences`

Body (JSON): non-empty subset of `{"operational_enabled": bool, "promotional_enabled": bool}`.
- Strict booleans only; unknown keys or empty body return `400 {"error": "invalid"}`.
- Updating one flag never changes the other.
- `promotional_enabled: true` records `promotional_opted_in_at` (preserving the initial timestamp on repeat calls).
- Setting either flag to `false` clears `promotional_opted_in_at` (for promotional) and cancels queued `pending` `PushDelivery` rows for that category (`last_error="opted_out"`).
- Returns the same payload shape as `GET`.

### `POST /api/v1/account/push/device`

Body (JSON):
```json
{
  "device_token": "web-token-...",
  "platform": "web",
  "permission_state": "granted",
  "locale": "en"
}
```
- `device_token`: required ASCII printable string without whitespace (16–512 chars). Stored strictly as a SHA-256 `token_digest`; raw tokens are not persisted or logged.
- `platform`: optional (`"web"` default, `"android"`, `"ios"`).
- `permission_state`: required (`"default"`, `"granted"`, `"denied"`).
- `locale`: optional (`"ar"` or `"en"`, defaults to `user.language` or `"ar"`).
- Reassignment: if `token_digest` was bound to another user or session, all pending deliveries for that device/digest are cancelled (`last_error="device_reassigned"`), the old `PushDevice` row is deleted, and a new `PushDevice` UUID is created for the caller's session.
- Replacing a session's token removes prior devices bound to that session (`last_error="device_replaced"`).
- Setting `permission_state` to `"default"` or `"denied"` cancels pending deliveries for that device (`last_error="permission_revoked"`).

### `POST /api/v1/account/push/device/remove`

Body (JSON): `{}` or `{"device_token": "..."}`.
- Removes matching device binding(s) belonging strictly to `(request.identity, request.login_session)` and cancels their pending deliveries (`last_error="device_removed"`).
- Never removes another account's or another session's device.
- Returns `{"removed": <int>, "device": <state or null>}`.

### `POST /api/v1/account/push/open`

Body (JSON): `{"id": "<push_delivery_uuid>"}`.
- Rechecks active customer session and ownership of both `PushDelivery` and its linked `InboxEntry`.
- Returns `404 {"error": "not_found"}` if missing or owned by another user.
- Idempotently records `opened_at` and returns a safe relative destination (`/orders/<canonical-uuid>`, `/help?case=<owned-reference>`, or `/inbox`):

```json
{
  "id": "<delivery_uuid>",
  "inbox_entry_id": "<entry_uuid>",
  "category": "operational",
  "destination": "/inbox",
  "order_id": null
}
```

### `POST /api/v1/account/push/test`

Body (JSON): `{"category": "operational" | "promotional"}`.
- Active only when test-channel delivery is enabled (`404` otherwise).
- Requires an active granted device for the current session (`409 {"error": "permission_required"}`) and category opt-in (`409 {"error": "opted_out"}`).
- Dispatches a generic test-channel notification without creating an `InboxEntry`.

## Lock-Screen Privacy, Classification & Lifecycle Guarantees

- **Generic lock-screen copy**: `title` is always `"BloomBite"` and `body` contains only localized generic text:
  - Operational EN: `"You have a new order or account update. Open the app to view it."`
  - Operational AR: `"لديك تحديث جديد في حسابك. افتح التطبيق لعرض التفاصيل."`
  - Promotional EN: `"You have a new offer available. Open the app to view it."`
  - Promotional AR: `"لديك عرض جديد متاح. افتح التطبيق لعرض التفاصيل."`
  - Order references, restaurant names, prices, addresses, phone numbers, codes, promo codes, and inbox message bodies are never included in `PushDelivery` or test-channel payloads.
- **Classification**: `apps.push.services.classify_kind` maps explicitly listed order, refund and support kinds to `"operational"`. Unknown kinds fail closed to `"promotional"`, requiring explicit opt-in. Future apps may register kinds via `register_kind_category(kind, category)`.
- In local development and tests the inbox transaction creates a pending delivery for each eligible device. Sending starts after commit. If that callback is interrupted, `deliver_pushes` resumes pending work. Rolling back the inbox transaction discards the delivery records and callbacks.
- **Idempotency & retries**: `dedupe_key = "<inbox_entry_id>:<token_digest>"` prevents duplicate deliveries on signal replay or retries. Transient errors increment `attempts` and back off `min(PUSH_RETRY_BASE_SECONDS * 2^(attempts - 1), 3600)` seconds (defaults: base `30`, max `5` attempts). Non-retryable errors or exhausted attempts mark `status="failed"`.
- **Logout, revocation & reassignment**:
  - `post_save` on `accounts.LoginSession` removes devices and cancels pending deliveries when `revoked_at` is saved (`auth/logout`, `staff/revoke`).
  - Bulk `.update(revoked_at=...)` paths (password reset, suspend, account close, session rotation) are enforced inside `deliver_push`: stale devices are deleted and deliveries are cancelled before calling the channel.
  - Device reassignment deletes the old `PushDevice` row (setting `PushDelivery.device = NULL`) and cancels pending deliveries; `deliver_push` also verifies `device.user_id == delivery.recipient_id`, `device.session_id == delivery.session_id`, `device.token_digest == delivery.token_digest`, active customer grant, permission state, and current category preference immediately before send.

## Retry Command & Settings

```bash
python manage.py deliver_pushes [--limit 100] [--include-failed] [--include-deferred]
```
Exits with `CommandError` if any delivery in the batch fails.

Optional Django settings:
- `PUSH_MAX_ATTEMPTS` (int, default `5`)
- `PUSH_RETRY_BASE_SECONDS` (int, default `30`)

## Web Component

`src/components/inbox/push-preferences.tsx` exports `PushPreferences({ locale: "ar" | "en" })`:
- Never calls `Notification.requestPermission()` on mount; asks only inside the user-initiated "Enable browser alerts" button.
- Shows test-channel controls only on QA builds when the backend allows delivery. Release builds display inbox availability in Arabic and English.
- Keeps the inbox usable when `Notification` is unavailable, permission is denied, or API calls fail.
- Rechecks `POST /api/v1/account/push/open` when opened with `?push_id=<uuid>`, redirecting only to validated `/inbox` or `/orders/<uuid>` destinations.
- Clears local device token state on cross-tab `bloombite-session` storage events.

## Real-Device Native Release Verification Checklist

Run these checks on physical **iOS (APNs)** and **Android (FCM)** devices before replacing the test channel with live credentials and approved consent copy:

1. **Credentials & Consent Gate**
   - Verify live provider credentials (APNs auth key / FCM service account), bundle IDs, and approved Arabic/English promotional consent text are signed off before flipping `credentials_approved` / `consent_approved`.
   - Confirm staging without an approved provider emits zero simulated or live pushes and reports delivery disabled. Run the remaining device checks only after implementing and approving the provider integration.
2. **Contextual Permission Prompt**
   - Fresh install, first launch: verify the OS notification permission dialog does **not** appear during onboarding or home browse before the customer opens inbox/alert context.
   - Tap "Enable alerts" in context: verify the native OS prompt appears once and granting registers the device token digest (`platform: "ios" | "android"`, `permission_state: "granted"`).
   - Deny permission on OS prompt: verify the app does not repeatedly re-prompt, explains how to enable in OS settings, and leaves the customer inbox fully usable.
   - Revoke permission in OS Settings while backgrounded, then return: verify the app syncs `permission_state: "denied"` and stops subsequent push deliveries.
3. **Independent Preferences & Explicit Promotional Opt-In**
   - Confirm promotional offers default to **Off** on a fresh account and cannot be sent until explicitly opted in.
   - Disable operational alerts while promotional is on (and vice versa), kill and relaunch, and sign out/in: verify both toggles persist independently across sessions.
   - Trigger an operational order update and a promotional test event: confirm each respects only its own toggle and an opt-out cancels queued retries.
4. **Lock-Screen Privacy (Locked, Unlocked, Banner & Notification Center)**
   - Send operational and promotional notifications with device locked (default OS preview settings) and unlocked (head-up banner / notification center) in both Arabic (RTL) and English (LTR).
   - Verify lock-screen text is strictly generic (`BloomBite` + generic update/offer sentence) and exposes **no** order reference, restaurant name, item name, price, address, phone number, pickup/delivery code, promo code, or support case text.
5. **Tap & Recipient Access Recheck (Foreground, Background, Terminated)**
   - **Same customer signed in**: tap from foreground, background, and killed/cold-start states -> verify `POST /api/v1/account/push/open` returns `200` and navigates cleanly to the inbox or exact `/orders/<uuid>` screen.
   - **Logged out**: sign out on the device, then tap an old notification remaining in the OS notification shade -> verify `401` redirects to sign-in without displaying prior order details.
   - **Switched account (User A -> User B)**: sign out of User A, sign in as User B on the same device, then tap User A's old notification -> verify `404` refuses access, shows no User A data, and keeps User B on their own inbox.
   - **Revoked session / closed account**: revoke User A's session server-side, trigger a delayed push retry and tap any delivered banner -> verify no new push arrives and opening forces re-authentication.
6. **Logout & Reassignment on Shared Hardware**
   - Sign in as User A, grant alerts, record device token registration. Sign out and verify the backend deleted User A's `PushDevice` row.
   - Sign in as User B without logging out User A (e.g., simulated forced session switch / token reuse): verify User A's `PushDevice` is deleted, queued User A deliveries are cancelled, and triggering a User A order update delivers zero pushes to the shared device.
7. **Offline / Provider Failure Recovery**
   - Disable network on device during order update, confirm the order and inbox entry commit and appear on reconnect via `GET /api/v1/account/inbox`.
   - Simulate APNs/FCM transient 5xx and invalid/expired token responses in staging: verify backoff retries occur, dead tokens are removed, and order placement/acceptance never fails or rolls back.
