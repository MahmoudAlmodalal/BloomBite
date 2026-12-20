import pytest
from django.test import Client

from apps.accounts.models import User

PREFS_URL = "/api/v1/account/push/preferences"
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
    return user, creds, _web_client(creds), _native_client(creds)


def test_preferences_require_active_customer_and_default_to_test_channel(customer, settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    _, _, web, native = customer

    assert Client().get(PREFS_URL).status_code == 401
    assert Client().post(
        PREFS_URL, {"operational_enabled": False}, content_type="application/json"
    ).status_code == 401

    driver_creds = {"email": "driver@example.test", "password": "driver sample"}
    driver = User.objects.create_user(**driver_creds, is_verified=True)
    driver.grants.create(role="driver")
    assert _native_client(driver_creds).get(PREFS_URL).status_code == 403

    assert web.get(PREFS_URL + "?extra=1").status_code == 400

    unprotected = Client(enforce_csrf_checks=True)
    unprotected.cookies = web.cookies
    assert unprotected.post(
        PREFS_URL, {"promotional_enabled": True}, content_type="application/json"
    ).status_code == 403

    resp = web.get(PREFS_URL)
    assert resp.status_code == 200
    assert "no-store" in resp["Cache-Control"]
    assert resp.json() == {
        "operational_enabled": True,
        "promotional_enabled": False,
        "promotional_opted_in_at": None,
        "channel": "test",
        "credentials_approved": False,
        "consent_approved": False,
        "device": None,
    }
    assert native.get(PREFS_URL).status_code == 200


def test_operational_and_promotional_preferences_stay_independent_across_sessions(customer):
    _, creds, web, native = customer

    # Reject malformed payloads.
    for bad_url, bad_body in (
        (PREFS_URL + "?x=1", {"operational_enabled": False}),
        (PREFS_URL, {}),
        (PREFS_URL, {"operational_enabled": "yes"}),
        (PREFS_URL, {"promotional_enabled": 1}),
        (PREFS_URL, {"operational_enabled": True, "extra": False}),
    ):
        assert web.post(bad_url, bad_body, content_type="application/json").status_code == 400

    # Turn off operational alerts only; promotional stays opted out.
    off_op = web.post(
        PREFS_URL, {"operational_enabled": False}, content_type="application/json"
    )
    assert off_op.status_code == 200
    assert "no-store" in off_op["Cache-Control"]
    data = off_op.json()
    assert data["operational_enabled"] is False
    assert data["promotional_enabled"] is False
    assert data["promotional_opted_in_at"] is None

    # Explicitly opt in to promotional only; operational stays False.
    on_promo = native.post(
        PREFS_URL, {"promotional_enabled": True}, content_type="application/json"
    )
    assert on_promo.status_code == 200
    data = on_promo.json()
    assert data["operational_enabled"] is False
    assert data["promotional_enabled"] is True
    assert data["promotional_opted_in_at"] is not None
    opted_in_at = data["promotional_opted_in_at"]
    assert data["channel"] == "test"
    assert data["credentials_approved"] is False
    assert data["consent_approved"] is False

    # Sign out and sign back in: both settings persist independently across sessions.
    assert web.post(LOGOUT_URL, {}, content_type="application/json").status_code == 200
    fresh_web = _web_client(creds)
    persisted = fresh_web.get(PREFS_URL).json()
    assert persisted["operational_enabled"] is False
    assert persisted["promotional_enabled"] is True
    assert persisted["promotional_opted_in_at"] == opted_in_at

    # Repeated opt-in preserves the initial consent timestamp.
    repeat = fresh_web.post(
        PREFS_URL, {"promotional_enabled": True}, content_type="application/json"
    )
    assert repeat.status_code == 200
    assert repeat.json()["promotional_opted_in_at"] == opted_in_at

    # Opting out of promotional clears timestamp without touching operational.
    opt_out = fresh_web.post(
        PREFS_URL, {"promotional_enabled": False}, content_type="application/json"
    )
    assert opt_out.status_code == 200
    data = opt_out.json()
    assert data["operational_enabled"] is False
    assert data["promotional_enabled"] is False
    assert data["promotional_opted_in_at"] is None
