from datetime import timedelta
from uuid import uuid4

import pytest
from django.test import Client
from django.utils import timezone

from apps.accounts.models import User

from ..models import InboxEntry, NotificationEvent

INBOX_URL = "/api/v1/account/inbox"
INBOX_READ_URL = "/api/v1/account/inbox/read"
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


@pytest.fixture
def customer(db, settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    creds = {"email": "nadia@example.test", "password": "private sample"}
    user = User.objects.create_user(**creds, is_verified=True, language="en")
    user.grants.create(role="customer")
    return user, _web_client(creds), _native_client(creds)


def test_inbox_get_requires_active_customer_and_valid_query_params(customer, settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    _, web, native = customer

    assert Client().get(INBOX_URL).status_code == 401

    driver_creds = {"email": "driver@example.test", "password": "driver sample"}
    driver = User.objects.create_user(**driver_creds, is_verified=True)
    driver.grants.create(role="driver")
    assert _native_client(driver_creds).get(INBOX_URL).status_code == 403

    assert web.get(INBOX_URL + "?locale=fr").status_code == 400
    assert web.get(INBOX_URL + "?filter=archived").status_code == 400
    assert web.get(INBOX_URL + "?extra=1").status_code == 400
    assert web.get(INBOX_URL + "?locale=en&locale=ar").status_code == 400
    assert web.get(INBOX_URL + "?filter=all&filter=unread").status_code == 400

    web_resp = web.get(INBOX_URL)
    assert web_resp.status_code == 200
    assert "no-store" in web_resp["Cache-Control"]
    assert web_resp.json() == {"entries": []}

    native_resp = native.get(INBOX_URL + "?locale=en&filter=all")
    assert native_resp.status_code == 200
    assert native_resp.json() == {"entries": []}


def _make_entry(
    recipient,
    *,
    kind="order_accepted",
    order_id=None,
    case_reference="",
    message_en="Accepted EN",
    message_ar="مقبول AR",
    read_at=None,
    created_at=None,
):
    created_at = created_at or timezone.now()
    event = NotificationEvent.objects.create(
        event_key=f"test:{uuid4()}",
        recipient=recipient,
        kind=kind,
        order_id=order_id,
        case_reference=case_reference,
        status=NotificationEvent.STATUS_DELIVERED,
        delivered_at=created_at,
    )
    return InboxEntry.objects.create(
        event=event,
        recipient=recipient,
        kind=kind,
        order_id=order_id,
        case_reference=case_reference,
        message_en=message_en,
        message_ar=message_ar,
        read_at=read_at,
        created_at=created_at,
    )


@pytest.fixture
def other_customer(db, settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    creds = {"email": "omar@example.test", "password": "other private sample"}
    user = User.objects.create_user(**creds, is_verified=True, language="ar")
    user.grants.create(role="customer")
    return user, _web_client(creds)


def test_inbox_localizes_filters_orders_and_isolates_accounts(customer, other_customer):
    user, web, _ = customer
    other, other_web = other_customer
    order_id = uuid4()
    older_time = timezone.now() - timedelta(minutes=10)
    newer_time = timezone.now() - timedelta(minutes=1)

    older = _make_entry(
        user,
        kind="order_accepted",
        order_id=order_id,
        message_en="Order accepted.",
        message_ar="تم قبول الطلب.",
        read_at=timezone.now(),
        created_at=older_time,
    )
    newer = _make_entry(
        user,
        kind="case_updated",
        case_reference="CASE-105",
        message_en="Case updated.",
        message_ar="تم تحديث الحالة.",
        created_at=newer_time,
    )
    _make_entry(other, message_en="Other secret", message_ar="سر آخر")

    en_all = web.get(INBOX_URL + "?locale=en&filter=all").json()["entries"]
    assert en_all == [
        {
            "id": str(newer.pk),
            "kind": "case_updated",
            "message": "Case updated.",
            "order_id": None,
            "case_reference": "CASE-105",
            "read": False,
            "created_at": newer.created_at.isoformat(),
        },
        {
            "id": str(older.pk),
            "kind": "order_accepted",
            "message": "Order accepted.",
            "order_id": str(order_id),
            "case_reference": None,
            "read": True,
            "created_at": older.created_at.isoformat(),
        },
    ]

    ar_unread = web.get(INBOX_URL + "?locale=ar&filter=unread").json()["entries"]
    assert [(e["id"], e["message"], e["read"]) for e in ar_unread] == [
        (str(newer.pk), "تم تحديث الحالة.", False)
    ]

    # Default locale follows user.language (ar for other_customer, en for customer).
    assert other_web.get(INBOX_URL).json()["entries"][0]["message"] == "سر آخر"
    assert web.get(INBOX_URL).json()["entries"][0]["message"] == "Case updated."


def test_inbox_mark_read_enforces_auth_csrf_privacy_and_syncs_across_clients(
    customer, other_customer
):
    user, web, native = customer
    _, other_web = other_customer
    entry = _make_entry(user, message_en="Unread entry", message_ar="رسالة غير مقروءة")

    assert (
        Client().post(INBOX_READ_URL, {"id": str(entry.pk)}, content_type="application/json")
    ).status_code == 401

    unprotected = Client(enforce_csrf_checks=True)
    unprotected.cookies = web.cookies
    assert (
        unprotected.post(INBOX_READ_URL, {"id": str(entry.pk)}, content_type="application/json")
    ).status_code == 403

    # Validation checks.
    for bad_url, bad_body in (
        (INBOX_READ_URL + "?id=" + str(entry.pk), {"id": str(entry.pk)}),
        (INBOX_READ_URL, {}),
        (INBOX_READ_URL, {"id": "not-a-uuid"}),
        (INBOX_READ_URL, {"id": 123}),
        (INBOX_READ_URL, {"id": str(entry.pk), "extra": True}),
    ):
        assert web.post(bad_url, bad_body, content_type="application/json").status_code == 400

    # Another account cannot read or mark the owner's entry read.
    denied = other_web.post(INBOX_READ_URL, {"id": str(entry.pk)}, content_type="application/json")
    assert denied.status_code == 404
    assert denied.json() == {"error": "not_found"}
    missing = web.post(INBOX_READ_URL, {"id": str(uuid4())}, content_type="application/json")
    assert missing.status_code == 404
    entry.refresh_from_db()
    assert entry.read_at is None

    # Mark read on web; idempotent second call preserves initial read_at.
    first = web.post(INBOX_READ_URL, {"id": str(entry.pk)}, content_type="application/json")
    assert first.status_code == 200
    assert "no-store" in first["Cache-Control"]
    assert first.json() == {"id": str(entry.pk), "read": True}
    entry.refresh_from_db()
    first_read_at = entry.read_at
    assert first_read_at is not None

    second = native.post(INBOX_READ_URL, {"id": str(entry.pk)}, content_type="application/json")
    assert second.status_code == 200
    assert second.json() == {"id": str(entry.pk), "read": True}
    entry.refresh_from_db()
    assert entry.read_at == first_read_at

    # Unread filter excludes it, and read state persists across sign-out and fresh sign-in.
    assert native.get(INBOX_URL + "?filter=unread").json() == {"entries": []}
    assert web.post(LOGOUT_URL, {}, content_type="application/json").status_code == 200
    fresh_web = _web_client({"email": "nadia@example.test", "password": "private sample"})
    entries = fresh_web.get(INBOX_URL + "?filter=all").json()["entries"]
    assert len(entries) == 1
    assert entries[0]["id"] == str(entry.pk)
    assert entries[0]["read"] is True
