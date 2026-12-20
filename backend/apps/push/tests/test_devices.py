from uuid import uuid4

import pytest
from django.test import Client
from django.utils import timezone

from apps.accounts.models import LoginSession, User
from apps.notifications.models import InboxEntry, NotificationEvent

from ..models import PushDelivery, PushDevice

PREFS_URL = "/api/v1/account/push/preferences"
DEVICE_URL = "/api/v1/account/push/device"
DEVICE_REMOVE_URL = "/api/v1/account/push/device/remove"
CSRF_URL = "/api/v1/auth/csrf"
LOGIN_URL = "/api/v1/auth/login"
NATIVE_LOGIN_URL = "/api/v1/auth/native-login"
LOGOUT_URL = "/api/v1/auth/logout"


def _csrf_token(client):
    resp = client.get(CSRF_URL)
    assert resp.status_code == 200
    return resp.json()["csrfToken"]


def _web_client(creds):
    client = Client(enforce_csrf_checks=True)
    token = _csrf_token(client)
    resp = client.post(
        LOGIN_URL,
        creds,
        content_type="application/json",
        HTTP_X_CSRFTOKEN=token,
    )
    assert resp.status_code == 200
    client.defaults["HTTP_X_CSRFTOKEN"] = _csrf_token(client)
    return client


def _native_client(creds):
    resp = Client().post(NATIVE_LOGIN_URL, creds, content_type="application/json")
    assert resp.status_code == 200
    return Client(HTTP_AUTHORIZATION="Bearer " + resp.json()["token"])


def _make_pending_delivery(user, device, *, category="operational"):
    event = NotificationEvent.objects.create(
        event_key=f"push-dev:{uuid4()}",
        recipient=user,
        kind="order_accepted" if category == "operational" else "promo_offer",
        status=NotificationEvent.STATUS_DELIVERED,
        delivered_at=timezone.now(),
    )
    entry = InboxEntry.objects.create(
        event=event,
        recipient=user,
        kind=event.kind,
        message_en="Private inbox text",
        message_ar="نص خاص",
    )
    return PushDelivery.objects.create(
        inbox_entry=entry,
        recipient=user,
        device=device,
        session=device.session,
        token_digest=device.token_digest,
        dedupe_key=f"{entry.pk}:{device.token_digest}",
        category=category,
        channel=PushDelivery.CHANNEL_TEST,
        locale=device.locale,
        title="BloomBite",
        body="You have a new order or account update. Open the app to view it.",
        status=PushDelivery.STATUS_PENDING,
    )


@pytest.fixture
def users(db, settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    creds_a = {"email": "nadia@example.test", "password": "private sample"}
    user_a = User.objects.create_user(**creds_a, is_verified=True, language="en")
    user_a.grants.create(role="customer")

    creds_b = {"email": "omar@example.test", "password": "other private sample"}
    user_b = User.objects.create_user(**creds_b, is_verified=True, language="ar")
    user_b.grants.create(role="customer")
    return (user_a, creds_a), (user_b, creds_b)


def test_device_registration_hashes_token_validates_inputs_and_cancels_on_denial(users):
    (user_a, creds_a), _ = users
    web = _web_client(creds_a)

    assert Client().post(
        DEVICE_URL,
        {"device_token": "tok-unauth-1234567890", "permission_state": "granted"},
        content_type="application/json",
    ).status_code == 401

    unprotected = Client(enforce_csrf_checks=True)
    unprotected.cookies = web.cookies
    assert unprotected.post(
        DEVICE_URL,
        {"device_token": "tok-csrf-1234567890", "permission_state": "granted"},
        content_type="application/json",
    ).status_code == 403

    for bad_url, bad_body in (
        (DEVICE_URL + "?x=1", {"device_token": "tok-12345678901234", "permission_state": "granted"}),
        (DEVICE_URL, {"device_token": "short", "permission_state": "granted"}),
        (DEVICE_URL, {"device_token": "has space 12345678", "permission_state": "granted"}),
        (DEVICE_URL, {"device_token": "x" * 513, "permission_state": "granted"}),
        (
            DEVICE_URL,
            {"device_token": "tok-12345678901234", "platform": "fax", "permission_state": "granted"},
        ),
        (DEVICE_URL, {"device_token": "tok-12345678901234", "permission_state": "prompt"}),
        (
            DEVICE_URL,
            {"device_token": "tok-12345678901234", "permission_state": "granted", "locale": "fr"},
        ),
        (
            DEVICE_URL,
            {"device_token": "tok-12345678901234", "permission_state": "granted", "extra": True},
        ),
    ):
        assert web.post(bad_url, bad_body, content_type="application/json").status_code == 400

    raw_token = "web-token-secret-1234567890"
    resp = web.post(
        DEVICE_URL,
        {
            "device_token": raw_token,
            "platform": "web",
            "permission_state": "granted",
            "locale": "en",
        },
        content_type="application/json",
    )
    assert resp.status_code == 200
    assert "no-store" in resp["Cache-Control"]
    assert resp.json()["device"] == {
        "platform": "web",
        "permission_state": "granted",
        "locale": "en",
        "active": True,
    }
    device = PushDevice.objects.get(user=user_a)
    assert raw_token not in device.token_digest
    assert len(device.token_digest) == 64

    pending = _make_pending_delivery(user_a, device)
    denied = web.post(
        DEVICE_URL,
        {
            "device_token": raw_token,
            "platform": "web",
            "permission_state": "denied",
            "locale": "en",
        },
        content_type="application/json",
    )
    assert denied.status_code == 200
    assert denied.json()["device"]["active"] is False
    assert denied.json()["device"]["permission_state"] == "denied"
    pending.refresh_from_db()
    assert pending.status == PushDelivery.STATUS_CANCELLED
    assert pending.last_error == "permission_revoked"


def test_logout_removes_only_logged_out_session_device_and_cancels_pending_deliveries(users):
    (user_a, creds_a), _ = users
    web = _web_client(creds_a)
    native = _native_client(creds_a)

    assert web.post(
        DEVICE_URL,
        {"device_token": "web-session-token-1234", "platform": "web", "permission_state": "granted"},
        content_type="application/json",
    ).status_code == 200
    assert native.post(
        DEVICE_URL,
        {
            "device_token": "native-session-tok-5678",
            "platform": "android",
            "permission_state": "granted",
        },
        content_type="application/json",
    ).status_code == 200

    web_device = PushDevice.objects.get(user=user_a, platform="web")
    native_device = PushDevice.objects.get(user=user_a, platform="android")
    web_delivery = _make_pending_delivery(user_a, web_device)
    native_delivery = _make_pending_delivery(user_a, native_device)

    assert web.post(LOGOUT_URL, {}, content_type="application/json").status_code == 200

    assert not PushDevice.objects.filter(pk=web_device.pk).exists()
    assert PushDevice.objects.filter(pk=native_device.pk).exists()
    web_delivery.refresh_from_db()
    native_delivery.refresh_from_db()
    assert web_delivery.status == PushDelivery.STATUS_CANCELLED
    assert web_delivery.last_error == "session_revoked"
    assert native_delivery.status == PushDelivery.STATUS_PENDING


def test_reassignment_detaches_prior_account_device_and_cancels_its_pending_deliveries(users):
    (user_a, creds_a), (user_b, creds_b) = users
    client_a = _web_client(creds_a)
    client_b = _web_client(creds_b)
    shared_token = "shared-device-token-abcdef1234"

    assert client_a.post(
        DEVICE_URL,
        {"device_token": shared_token, "platform": "web", "permission_state": "granted"},
        content_type="application/json",
    ).status_code == 200
    device_a = PushDevice.objects.get(user=user_a)
    delivery_a = _make_pending_delivery(user_a, device_a)

    # User B registers the same device token even before User A logs out.
    assert client_b.post(
        DEVICE_URL,
        {
            "device_token": shared_token,
            "platform": "web",
            "permission_state": "granted",
            "locale": "ar",
        },
        content_type="application/json",
    ).status_code == 200

    assert not PushDevice.objects.filter(pk=device_a.pk).exists()
    device_b = PushDevice.objects.get(user=user_b)
    assert device_b.pk != device_a.pk
    assert device_b.token_digest == device_a.token_digest

    delivery_a.refresh_from_db()
    assert delivery_a.device_id is None
    assert delivery_a.status == PushDelivery.STATUS_CANCELLED
    assert delivery_a.last_error == "device_reassigned"

    # User A's session no longer reports a bound device.
    assert client_a.get(PREFS_URL).json()["device"] is None


def test_device_remove_only_detaches_callers_own_session_device(users):
    (user_a, creds_a), (user_b, creds_b) = users
    client_a = _web_client(creds_a)
    client_b = _web_client(creds_b)
    token_a = "user-a-device-token-123456"
    token_b = "user-b-device-token-123456"

    client_a.post(
        DEVICE_URL,
        {"device_token": token_a, "platform": "web", "permission_state": "granted"},
        content_type="application/json",
    )
    client_b.post(
        DEVICE_URL,
        {"device_token": token_b, "platform": "web", "permission_state": "granted"},
        content_type="application/json",
    )
    device_a = PushDevice.objects.get(user=user_a)
    delivery_a = _make_pending_delivery(user_a, device_a)

    # User B cannot remove User A's device token.
    wrong = client_b.post(
        DEVICE_REMOVE_URL, {"device_token": token_a}, content_type="application/json"
    )
    assert wrong.status_code == 200
    assert wrong.json() == {"removed": 0, "device": client_b.get(PREFS_URL).json()["device"]}
    assert PushDevice.objects.filter(pk=device_a.pk).exists()
    delivery_a.refresh_from_db()
    assert delivery_a.status == PushDelivery.STATUS_PENDING

    # User A removes their own device without query params.
    assert client_a.post(
        DEVICE_REMOVE_URL + "?x=1", {}, content_type="application/json"
    ).status_code == 400
    removed = client_a.post(DEVICE_REMOVE_URL, {}, content_type="application/json")
    assert removed.status_code == 200
    assert removed.json() == {"removed": 1, "device": None}
    assert not PushDevice.objects.filter(pk=device_a.pk).exists()
    delivery_a.refresh_from_db()
    assert delivery_a.status == PushDelivery.STATUS_CANCELLED
    assert delivery_a.last_error == "device_removed"
    assert PushDevice.objects.filter(user=user_b).exists()


def test_session_save_revocation_detaches_device_and_cancels_pending_deliveries(users):
    (user_a, creds_a), _ = users
    native = _native_client(creds_a)
    native.post(
        DEVICE_URL,
        {
            "device_token": "revoked-session-token-1234",
            "platform": "ios",
            "permission_state": "granted",
        },
        content_type="application/json",
    )
    device = PushDevice.objects.get(user=user_a)
    delivery = _make_pending_delivery(user_a, device)

    session = LoginSession.objects.get(pk=device.session_id)
    session.revoked_at = timezone.now()
    session.save(update_fields=["revoked_at"])

    assert not PushDevice.objects.filter(pk=device.pk).exists()
    delivery.refresh_from_db()
    assert delivery.status == PushDelivery.STATUS_CANCELLED
    assert delivery.last_error == "session_revoked"
