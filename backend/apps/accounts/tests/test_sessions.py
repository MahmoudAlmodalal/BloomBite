from datetime import timedelta
from unittest.mock import patch

import pytest
from django.test import Client
from django.utils import timezone

from apps.accounts.models.core import Grant, User

pytestmark = pytest.mark.django_db
AUTH = "/api/v1/auth/"
CREDENTIALS = {"email": "Customer@example.com", "password": "Customer-Test-Password!"}


@pytest.fixture
def customer():
    user = User.objects.create_user(**CREDENTIALS, is_verified=True)
    return Grant.objects.create(user=user, role="customer")


def login(client, native=False, **headers):
    return client.post(
        AUTH + ("native-login" if native else "login"),
        CREDENTIALS,
        content_type="application/json",
        headers=headers,
    )


def test_web_sign_in_csrf_and_logout(customer, settings):
    settings.SESSION_COOKIE_SECURE = True
    web = Client(enforce_csrf_checks=True)
    assert web.get("/api/v1/restaurants").status_code == 200
    assert web.get(AUTH + "session").status_code == 401
    assert login(web).status_code == 403
    assert login(web, **{"X-BloomBite-Native": "1"}).status_code == 403
    csrf = web.get(AUTH + "csrf").json()["csrfToken"]
    response = login(web, **{"X-CSRFToken": csrf})
    assert response.status_code == 200
    assert "token" not in response.json()
    cookie = response.cookies[settings.SESSION_COOKIE_NAME]
    assert cookie["httponly"] and cookie["secure"]
    assert web.get(AUTH + "session").json()["email"] == CREDENTIALS["email"].lower()
    assert web.get(AUTH + "session", HTTP_AUTHORIZATION="Bearer wrong").status_code == 401
    assert web.get(AUTH + "session", HTTP_X_IDENTITY_ID="0").status_code == 401
    assert web.post(AUTH + "logout").status_code == 403
    assert web.post(AUTH + "logout", HTTP_X_BLOOMBITE_NATIVE="1").status_code == 403
    csrf = web.get(AUTH + "csrf").json()["csrfToken"]
    assert web.post(AUTH + "logout", HTTP_X_CSRFTOKEN=csrf).status_code == 200
    web.cookies[settings.SESSION_COOKIE_NAME] = cookie.value
    assert web.get(AUTH + "session").status_code == 401


def test_native_restoration_expiry_and_device_logout(customer):
    device = Client(enforce_csrf_checks=True)
    first, second = [login(device, native=True).json()["token"] for _ in range(2)]
    restored = Client(HTTP_AUTHORIZATION=f"Bearer {first}")
    other = Client(HTTP_AUTHORIZATION=f"Bearer {second}")
    assert restored.get(AUTH + "session").json()["id"] == customer.user_id
    assert restored.post(AUTH + "logout").status_code == 200
    assert restored.get(AUTH + "session").status_code == 401
    assert other.get(AUTH + "session").status_code == 200
    with patch("django.utils.timezone.now", return_value=timezone.now() + timedelta(days=90)):
        assert other.get(AUTH + "session").status_code == 401


@pytest.mark.parametrize("native", [True, False])
def test_inactive_grant_blocks_access_but_allows_permanent_logout(customer, native, settings):
    client = Client(enforce_csrf_checks=True)
    headers = {}
    if native:
        token = login(client, native=True).json()["token"]
        headers["Authorization"] = f"Bearer {token}"
    else:
        csrf = client.get(AUTH + "csrf").json()["csrfToken"]
        assert login(client, **{"X-CSRFToken": csrf}).status_code == 200
        cookie = client.cookies[settings.SESSION_COOKIE_NAME].value
        headers["X-CSRFToken"] = client.get(AUTH + "csrf").json()["csrfToken"]
    customer.active = False
    customer.save()
    assert client.get(AUTH + "session", headers=headers).status_code == 401
    if not native:
        assert client.post(AUTH + "logout").status_code == 403
    stale = {**headers, "X-Identity-ID": "0"}
    assert client.post(AUTH + "logout", headers=stale).status_code == 401
    assert client.post(AUTH + "logout", headers=headers).status_code == 200
    customer.active = True
    customer.save()
    if not native:
        client.cookies[settings.SESSION_COOKIE_NAME] = cookie
    assert client.get(AUTH + "session", headers=headers).status_code == 401


def test_failed_login_is_neutral(client):
    unknown = login(client)
    user = User.objects.create_user(**CREDENTIALS)
    Grant.objects.create(user=user, role="customer")
    unverified = login(client)
    assert unknown.status_code == unverified.status_code == 401
    assert unknown.json() == unverified.json()


def test_login_switch_retires_prior_web_cookie(client, customer, settings):
    assert login(client).status_code == 200
    old = Client()
    old.cookies[settings.SESSION_COOKIE_NAME] = client.cookies[settings.SESSION_COOKIE_NAME].value
    second = dict(CREDENTIALS, email="other@example.org")
    user = User.objects.create_user(**second, is_verified=True)
    Grant.objects.create(user=user, role="customer")
    assert client.post(AUTH + "login", second, content_type="application/json").status_code == 200
    assert client.get(AUTH + "session").json()["id"] == user.pk
    assert old.get(AUTH + "session").status_code == 401
    assert client.get(AUTH + "session", HTTP_X_IDENTITY_ID=str(customer.user_id)).status_code == 401


@pytest.mark.parametrize("email", ["invalid\x00@example.org", "bad\ud800@example.org"])
def test_malformed_identifier_cannot_trigger_server_error(client, email):
    response = client.post(
        AUTH + "login", dict(CREDENTIALS, email=email), content_type="application/json"
    )
    assert response.status_code == 400
