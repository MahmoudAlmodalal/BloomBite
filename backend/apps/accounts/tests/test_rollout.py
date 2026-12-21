from uuid import uuid4

import pyotp
import pytest
from django.test import Client, RequestFactory, override_settings

from apps.catalog.models import Restaurant

from ..rollout import (
    ROLLOUT_GROUPS,
    active_rollout_groups,
    is_rollout_enabled,
    is_safe_relative_path,
    maybe_redirect_console,
    wants_json_or_csv,
)
from .test_lifecycle import PASSWORD, admin_login, employee, login, post

pytestmark = pytest.mark.django_db
CONSOLE = "/api/v1/staff/console"

EXPECTED_GROUPS = frozenset(
    {
        "overview",
        "onboarding",
        "platform_admin",
        "workspace",
        "orders",
        "delivery",
        "payments_ops",
        "support",
        "reports",
        "promotions",
        "finance_core",
        "finance_reconcile",
        "finance_settlement",
        "finance_reports",
        "payment_simulator",
    }
)


@pytest.fixture
def operator(client):
    user = admin_login(client)
    user.language = "en"
    user.save()
    return client.get("/api/v1/auth/session").json()["grant_id"]


def test_registry_defaults_off_and_parses_env_and_settings(monkeypatch):
    assert ROLLOUT_GROUPS == EXPECTED_GROUPS
    monkeypatch.delenv("DASHBOARD_ROLLOUT_GROUPS", raising=False)
    assert active_rollout_groups() == frozenset()
    for group in EXPECTED_GROUPS:
        assert is_rollout_enabled(group) is False

    monkeypatch.setenv("DASHBOARD_ROLLOUT_GROUPS", " Onboarding , unknown_group , ORDERS ")
    assert active_rollout_groups() == frozenset({"onboarding", "orders"})
    assert is_rollout_enabled("onboarding") is True
    assert is_rollout_enabled("orders") is True
    assert is_rollout_enabled("support") is False
    assert is_rollout_enabled("unknown_group") is False

    with override_settings(DASHBOARD_ROLLOUT_GROUPS=""):
        assert active_rollout_groups() == frozenset()

    with override_settings(DASHBOARD_ROLLOUT_GROUPS="*"):
        assert active_rollout_groups() == EXPECTED_GROUPS

    with override_settings(DASHBOARD_ROLLOUT_GROUPS="all"):
        assert active_rollout_groups() == EXPECTED_GROUPS

    with override_settings(DASHBOARD_ROLLOUT_GROUPS=["Finance_Core", "bad"]):
        assert active_rollout_groups() == frozenset({"finance_core"})


@pytest.mark.parametrize(
    "unsafe_target",
    [
        "",
        "admin/restaurants",
        "https://evil.example/admin/restaurants",
        "//evil.example/admin/restaurants",
        "/\\evil.example",
        "/admin\\restaurants",
        "/admin/restaurants\r\nSet-Cookie: a=1",
        "/admin/restaurants\x00",
        "/admin/../api/v1/auth/session",
    ],
)
def test_maybe_redirect_console_rejects_unsafe_targets(unsafe_target):
    assert is_safe_relative_path(unsafe_target) is False
    request = RequestFactory().get(CONSOLE)
    with (
        override_settings(DASHBOARD_ROLLOUT_GROUPS="onboarding"),
        pytest.raises(ValueError, match="Unsafe redirect target"),
    ):
        maybe_redirect_console(request, "onboarding", unsafe_target)


def test_maybe_redirect_console_methods_and_content_negotiation():
    factory = RequestFactory()
    with override_settings(DASHBOARD_ROLLOUT_GROUPS="onboarding"):
        head_resp = maybe_redirect_console(
            factory.head(f"{CONSOLE}?state=submitted&email=a@b.test"),
            "onboarding",
            "/admin/restaurants",
            allowed_params=("state", "page", "email"),
        )
        assert head_resp is not None
        assert head_resp.status_code == 302
        assert head_resp["Location"] == "/admin/restaurants?state=submitted"

        for method in ("post", "put", "patch", "delete"):
            req = getattr(factory, method)(f"{CONSOLE}?state=submitted")
            assert maybe_redirect_console(req, "onboarding", "/admin/restaurants") is None

        assert wants_json_or_csv(factory.get(f"{CONSOLE}?format=json")) is True
        assert wants_json_or_csv(factory.get(f"{CONSOLE}?format=csv")) is True
        assert wants_json_or_csv(factory.get(CONSOLE, HTTP_ACCEPT="application/json")) is True
        assert wants_json_or_csv(factory.get(CONSOLE, HTTP_ACCEPT="application/json;q=0")) is False
        assert (
            wants_json_or_csv(factory.get(CONSOLE, HTTP_ACCEPT="text/html,application/json"))
            is False
        )
        assert (
            maybe_redirect_console(
                factory.get(CONSOLE, HTTP_ACCEPT="text/csv"),
                "onboarding",
                "/admin/restaurants",
            )
            is None
        )


@override_settings(DASHBOARD_ROLLOUT_GROUPS="platform_admin")
def test_platform_reads_redirect_after_authorization_and_keep_fallback(client, operator):
    from apps.accounts.models import Grant

    Grant.objects.filter(pk=operator).update(support=True)
    for route, destination in (
        ("admin", "/admin/staff?page=2"),
        ("audit", "/admin/audit?page=2"),
        ("support", "/admin/customers"),
    ):
        path = f"{CONSOLE}/{route}"
        assert Client().get(path).status_code == 401
        response = client.get(path, {"page": "2", "query": "private", "email": "private"})
        assert response.status_code == 302
        assert response["Location"] == destination
        fallback = client.get(path, {"legacy": "1"})
        assert fallback.status_code == 200
        assert fallback["Content-Type"].startswith("text/html")
        assert "Location" not in client.post(path, {"grant_id": operator})


def test_default_off_renders_legacy_html(client):
    admin_login(client)
    response = client.get(CONSOLE)
    assert response.status_code == 200
    assert "text/html" in response.headers["Content-Type"]
    body = response.content.decode()
    assert 'dir="rtl"' in body
    assert 'name="csrfmiddlewaretoken"' in body


def test_enabled_onboarding_redirects_queue_and_detail_safely(client, operator):
    restaurant = Restaurant.objects.create(
        slug="redirect-cafe",
        name_ar="مقهى",
        name_en="Redirect Cafe",
        description_ar="وصف",
        description_en="Desc",
    )
    with override_settings(DASHBOARD_ROLLOUT_GROUPS="onboarding"):
        queue_resp = client.get(
            CONSOLE,
            {
                "state": "submitted",
                "page": "2",
                "email": "secret@x.test",
                "phone": "0599000000",
                "token": "secret-token",
                "extra": "drop-me",
            },
        )
        assert queue_resp.status_code == 302
        assert queue_resp["Location"] == "/admin/restaurants?state=submitted&page=2"
        cache_control = queue_resp.headers["Cache-Control"]
        assert "private" in cache_control
        assert "no-store" in cache_control
        vary = {part.strip() for part in queue_resp.headers["Vary"].split(",")}
        assert {"Accept", "Cookie"} <= vary
        assert queue_resp.headers["X-Content-Type-Options"] == "nosniff"
        assert queue_resp.headers["Referrer-Policy"] == "same-origin"

        html_accept_resp = client.get(
            f"{CONSOLE}?state=draft",
            HTTP_ACCEPT="text/html,application/json;q=0.9",
        )
        assert html_accept_resp.status_code == 302
        assert html_accept_resp["Location"] == "/admin/restaurants?state=draft"

        detail_resp = client.get(
            CONSOLE,
            {
                "restaurant_id": str(restaurant.pk),
                "email": "secret@x.test",
                "state": "submitted",
            },
        )
        assert detail_resp.status_code == 302
        assert detail_resp["Location"] == f"/admin/restaurants/{restaurant.pk}"

        assert client.get(CONSOLE, {"restaurant_id": "not-a-uuid"}).status_code == 404
        assert client.get(CONSOLE, {"restaurant_id": str(uuid4())}).status_code == 404


def test_auth_and_mfa_enforced_before_redirect(client):
    with override_settings(DASHBOARD_ROLLOUT_GROUPS="onboarding"):
        anon = client.get(CONSOLE)
        assert anon.status_code == 401
        assert "Location" not in anon.headers

        customer_client = Client()
        login(customer_client, employee("customer-rollout@example.com").email)
        customer_resp = customer_client.get(CONSOLE)
        assert customer_resp.status_code == 403
        assert "Location" not in customer_resp.headers

        no_ops_client = Client()
        no_ops_user = employee("no-ops@example.com", "platform", can_manage=False)
        no_ops_grant = login(no_ops_client, no_ops_user.email)["grants"][0]
        secret = post(no_ops_client, "auth/mfa/enroll").json()["secret"]
        assert (
            post(no_ops_client, "auth/mfa/verify", code=pyotp.TOTP(secret).now()).status_code == 200
        )
        assert post(no_ops_client, "workspace/select", grant_id=no_ops_grant["id"]).status_code == (
            200
        )
        no_ops_resp = no_ops_client.get(CONSOLE)
        assert no_ops_resp.status_code == 403
        assert "Location" not in no_ops_resp.headers

        no_mfa_client = Client()
        no_mfa_user = employee("no-mfa@example.com", "platform", operations=True)
        no_mfa_grant = login(no_mfa_client, no_mfa_user.email)["grants"][0]
        # Selecting a platform grant before MFA verification is denied; neither step may redirect.
        assert post(no_mfa_client, "workspace/select", grant_id=no_mfa_grant["id"]).status_code == (
            403
        )
        no_mfa_resp = no_mfa_client.get(CONSOLE)
        assert no_mfa_resp.status_code == 403
        assert "Location" not in no_mfa_resp.headers

        native_user = employee("native-ops@example.com", "platform", operations=True)
        native_login = post(
            Client(), "auth/native-login", email=native_user.email, password=PASSWORD
        )
        assert native_login.status_code == 200
        native_data = native_login.json()
        auth_headers = {"HTTP_AUTHORIZATION": f"Bearer {native_data['token']}"}
        native_secret = (
            Client()
            .post("/api/v1/auth/mfa/enroll", {}, content_type="application/json", **auth_headers)
            .json()["secret"]
        )
        assert (
            Client()
            .post(
                "/api/v1/auth/mfa/verify",
                {"code": pyotp.TOTP(native_secret).now()},
                content_type="application/json",
                **auth_headers,
            )
            .status_code
            == 200
        )
        assert (
            Client()
            .post(
                "/api/v1/workspace/select",
                {"grant_id": native_data["grants"][0]["id"]},
                content_type="application/json",
                **auth_headers,
            )
            .status_code
            == 200
        )
        native_resp = Client().get(CONSOLE, **auth_headers)
        assert native_resp.status_code == 403
        assert "Location" not in native_resp.headers


def test_json_and_csv_requests_never_redirect(client, operator):
    with override_settings(DASHBOARD_ROLLOUT_GROUPS="onboarding"):
        json_param = client.get(CONSOLE, {"format": "json"})
        assert json_param.status_code == 200
        assert "Location" not in json_param.headers

        csv_param = client.get(CONSOLE, {"format": "csv"})
        assert csv_param.status_code == 200
        assert "Location" not in csv_param.headers

        accept_json = client.get(CONSOLE, HTTP_ACCEPT="application/json")
        assert accept_json.status_code == 200
        assert "Location" not in accept_json.headers

        accept_json_multi = client.get(CONSOLE, HTTP_ACCEPT="application/json, text/plain, */*")
        assert accept_json_multi.status_code == 200
        assert "Location" not in accept_json_multi.headers


def test_write_then_toggle_reads_once_without_redirect_or_replay(client, operator):
    session_before = client.get("/api/v1/auth/session").json()

    # Step 1: Create draft while onboarding flag is OFF (legacy mode).
    with override_settings(DASHBOARD_ROLLOUT_GROUPS=""):
        created = client.post(
            CONSOLE,
            {"action": "create", "slug": "rollout-cafe", "grant_id": operator},
        )
        assert created.status_code == 200
        assert Restaurant.objects.filter(slug="rollout-cafe").count() == 1
        restaurant = Restaurant.objects.get(slug="rollout-cafe")

    # Step 2: Toggle ON -> GET redirects to Next.js, POST runs normally without redirect/replay.
    with override_settings(DASHBOARD_ROLLOUT_GROUPS="onboarding"):
        session_on = client.get("/api/v1/auth/session").json()
        assert session_on["id"] == session_before["id"]
        assert session_on["grant_id"] == session_before["grant_id"]

        redirected = client.get(CONSOLE, {"restaurant_id": str(restaurant.pk)})
        assert redirected.status_code == 302
        assert redirected["Location"] == f"/admin/restaurants/{restaurant.pk}"
        assert Restaurant.objects.filter(slug="rollout-cafe").count() == 1

        saved = client.post(
            CONSOLE,
            {
                "action": "save",
                "grant_id": operator,
                "restaurant_id": str(restaurant.pk),
                "revision": 1,
                "name_ar": "مقهى الإطلاق",
                "name_en": "Rollout Cafe",
                "description_ar": "وصف",
                "description_en": "Saved once",
                "phone": "0123456789",
                "email": "rollout@example.com",
            },
        )
        assert saved.status_code == 200
        assert "Location" not in saved.headers

        duplicate = client.post(
            CONSOLE,
            {"action": "create", "slug": "rollout-cafe", "grant_id": operator},
        )
        assert duplicate.status_code == 409
        assert "Location" not in duplicate.headers
        assert Restaurant.objects.filter(slug="rollout-cafe").count() == 1

    # Step 3: Toggle OFF -> legacy GET reads the single saved record without losing work.
    with override_settings(DASHBOARD_ROLLOUT_GROUPS=""):
        session_off = client.get("/api/v1/auth/session").json()
        assert session_off["id"] == session_before["id"]
        assert session_off["grant_id"] == session_before["grant_id"]

        detail = client.get(CONSOLE, {"restaurant_id": str(restaurant.pk)})
        assert detail.status_code == 200
        detail_html = detail.content.decode()
        assert "Rollout Cafe" in detail_html
        assert "rollout-cafe" in detail_html
        assert Restaurant.objects.filter(slug="rollout-cafe").count() == 1

        queue = client.get(CONSOLE)
        assert queue.status_code == 200
        assert queue.content.decode().count("rollout-cafe") >= 1
        assert Restaurant.objects.filter(slug="rollout-cafe").count() == 1

    # Step 4: Toggle ON again -> queue GET safely redirects back to Next.js.
    with override_settings(DASHBOARD_ROLLOUT_GROUPS="onboarding"):
        back_on = client.get(CONSOLE)
        assert back_on.status_code == 302
        assert back_on["Location"] == "/admin/restaurants"
        assert Restaurant.objects.filter(slug="rollout-cafe").count() == 1
