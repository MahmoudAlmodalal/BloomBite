"""Security, scope, MFA, CSRF, and revocation tests for /api/v1/workspace/{menu,stock,hours,pause}."""

from decimal import Decimal

import pyotp
import pytest
from django.test import Client

from apps.catalog.models import MenuItem, MenuSection, Restaurant, RestaurantApplication
from apps.delivery.models import Driver

from .test_lifecycle import PASSWORD, employee, login, post

pytestmark = pytest.mark.django_db

MENU = "workspace/menu"
PUBLISH = "workspace/menu/publish"
STOCK = "workspace/stock"
HOURS = "workspace/hours"
PAUSE = "workspace/pause"


def _restaurant(slug="ws-menu-rest"):
    restaurant = Restaurant.objects.create(
        slug=slug,
        name_ar="مطعم قائمة",
        name_en="Menu Rest",
        description_ar="وصف المطعم",
        description_en="Restaurant description",
        is_visible=True,
    )
    RestaurantApplication.objects.create(
        restaurant=restaurant,
        state="approved",
        name_ar=restaurant.name_ar,
        name_en=restaurant.name_en,
        description_ar=restaurant.description_ar,
        description_en=restaurant.description_en,
        email="owner@example.test",
        phone="+970599111222",
    )
    section = MenuSection.objects.create(
        restaurant=restaurant,
        name_ar="رئيسي",
        name_en="Mains",
        is_visible=True,
        sort_order=0,
    )
    item = MenuItem.objects.create(
        section=section,
        name_ar="طبق",
        name_en="Dish",
        description_ar="وصف",
        description_en="Description",
        price_amount=Decimal("25.00"),
        currency="ILS",
        is_visible=True,
        sort_order=0,
    )
    return restaurant, item


def _csrf_token(client):
    response = client.get("/api/v1/auth/csrf")
    assert response.status_code == 200
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
    return response.json()["csrfToken"]


def _web_login(email, *, enforce_csrf=True):
    client = Client(enforce_csrf_checks=enforce_csrf)
    token = _csrf_token(client)
    response = client.post(
        "/api/v1/auth/login",
        {"email": email, "password": PASSWORD},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=token,
    )
    assert response.status_code == 200
    client.defaults["HTTP_X_CSRFTOKEN"] = _csrf_token(client)
    return client, response.json()


def _select_role(email, role, *, restaurant=None, member_role="", mfa=False):
    user = employee(email, role, restaurant=restaurant, member_role=member_role)
    client, session = _web_login(user.email, enforce_csrf=True)
    grant_id = session["grants"][0]["id"]
    if role == "driver":
        Driver.objects.create(grant_id=grant_id, approved=True)
    if role == "platform" and mfa:
        secret = client.post("/api/v1/auth/mfa/enroll", {}, content_type="application/json").json()["secret"]
        verify = client.post(
            "/api/v1/auth/mfa/verify",
            {"code": pyotp.TOTP(secret).now()},
            content_type="application/json",
        )
        assert verify.status_code == 200
        client.defaults["HTTP_X_CSRFTOKEN"] = _csrf_token(client)
    if role != "platform" or mfa:
        selected = client.post(
            "/api/v1/workspace/select",
            {"grant_id": grant_id},
            content_type="application/json",
        )
        assert selected.status_code == 200
    return user, client, grant_id


def _assert_private(response):
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))


def test_role_matrix_matches_django_workspace_endpoints():
    restaurant, item = _restaurant()
    _, owner_client, owner_grant = _select_role(
        "wm-owner@example.test", "restaurant", restaurant=restaurant, member_role="owner"
    )
    _, manager_client, manager_grant = _select_role(
        "wm-manager@example.test", "restaurant", restaurant=restaurant, member_role="manager"
    )
    _, kitchen_client, kitchen_grant = _select_role(
        "wm-kitchen@example.test", "restaurant", restaurant=restaurant, member_role="kitchen"
    )

    for client, grant_id, can_menu, can_owner in (
        (owner_client, owner_grant, True, True),
        (manager_client, manager_grant, True, False),
        (kitchen_client, kitchen_grant, False, False),
    ):
        menu_res = client.get(f"/api/v1/{MENU}", {"grant_id": grant_id})
        _assert_private(menu_res)
        assert menu_res.status_code == (200 if can_menu else 403)

        stock_res = client.get(f"/api/v1/{STOCK}", {"grant_id": grant_id})
        _assert_private(stock_res)
        assert stock_res.status_code == 200

        hours_res = client.get(f"/api/v1/{HOURS}", {"grant_id": grant_id})
        _assert_private(hours_res)
        assert hours_res.status_code == (200 if can_owner else 403)

        pause_res = client.get(f"/api/v1/{PAUSE}", {"grant_id": grant_id})
        _assert_private(pause_res)
        assert pause_res.status_code == (200 if can_owner else 403)

        stock_post = client.post(
            f"/api/v1/{STOCK}",
            {"grant_id": grant_id, "item_id": str(item.pk), "in_stock": True},
            content_type="application/json",
        )
        _assert_private(stock_post)
        assert stock_post.status_code == 200

        pause_post = client.post(
            f"/api/v1/{PAUSE}",
            {"grant_id": grant_id, "paused": False},
            content_type="application/json",
        )
        _assert_private(pause_post)
        assert pause_post.status_code == (200 if can_owner else 403)

        hours_post = client.post(
            f"/api/v1/{HOURS}",
            {
                "grant_id": grant_id,
                "revision": 0,
                "timezone": "UTC",
                "weekly": [{"start": "00:00", "end": "00:00"}] * 7,
                "exceptions": {},
            },
            content_type="application/json",
        )
        _assert_private(hours_post)
        assert hours_post.status_code == (200 if can_owner else 403)

        publish_post = client.post(
            f"/api/v1/{PUBLISH}",
            {"grant_id": grant_id, "revision": menu_res.json()["revision"] if can_menu else 1},
            content_type="application/json",
        )
        _assert_private(publish_post)
        assert publish_post.status_code == (200 if can_menu else 403)


def test_customer_driver_and_platform_sessions_denied_even_with_mfa():
    restaurant, item = _restaurant("ws-menu-denied")
    _, owner_client, owner_grant = _select_role(
        "wm-target-owner@example.test", "restaurant", restaurant=restaurant, member_role="owner"
    )
    assert owner_client.get(f"/api/v1/{MENU}", {"grant_id": owner_grant}).status_code == 200

    for idx, (role, mfa) in enumerate(
        (("customer", False), ("driver", False), ("platform", False), ("platform", True))
    ):
        _, actor, _ = _select_role(f"wm-denied-{idx}@example.test", role, mfa=mfa)
        for route in (MENU, STOCK, HOURS, PAUSE):
            res = actor.get(f"/api/v1/{route}", {"grant_id": owner_grant})
            _assert_private(res)
            assert res.status_code == 403
        for route, payload in (
            (PUBLISH, {"grant_id": owner_grant, "revision": 1}),
            (STOCK, {"grant_id": owner_grant, "item_id": str(item.pk), "in_stock": False}),
            (PAUSE, {"grant_id": owner_grant, "paused": True}),
            (
                HOURS,
                {
                    "grant_id": owner_grant,
                    "revision": 0,
                    "timezone": "UTC",
                    "weekly": [None] * 7,
                    "exceptions": {},
                },
            ),
        ):
            res = actor.post(f"/api/v1/{route}", payload, content_type="application/json")
            _assert_private(res)
            assert res.status_code == 403


def test_csrf_identity_header_and_revoked_grant_block_writes():
    restaurant, item = _restaurant("ws-menu-csrf")
    user, owner_client, owner_grant = _select_role(
        "wm-csrf-owner@example.test", "restaurant", restaurant=restaurant, member_role="owner"
    )
    draft = owner_client.get(f"/api/v1/{MENU}", {"grant_id": owner_grant}).json()

    # Missing CSRF token on cookie-session POSTs must be rejected 403.
    no_csrf = Client(enforce_csrf_checks=True)
    no_csrf.cookies = owner_client.cookies.copy()
    for route, payload in (
        (MENU, {"grant_id": owner_grant, **draft}),
        (PUBLISH, {"grant_id": owner_grant, "revision": draft["revision"]}),
        (STOCK, {"grant_id": owner_grant, "item_id": str(item.pk), "in_stock": False}),
        (PAUSE, {"grant_id": owner_grant, "paused": True}),
        (
            HOURS,
            {
                "grant_id": owner_grant,
                "revision": 0,
                "timezone": "UTC",
                "weekly": [None] * 7,
                "exceptions": {},
            },
        ),
    ):
        assert no_csrf.post(f"/api/v1/{route}", payload, content_type="application/json").status_code == 403

    # Mismatched X-Identity-ID must be rejected 401.
    mismatch = owner_client.post(
        f"/api/v1/{PAUSE}",
        {"grant_id": owner_grant, "paused": True},
        content_type="application/json",
        HTTP_X_IDENTITY_ID=str(user.pk + 999),
    )
    assert mismatch.status_code == 401
    assert owner_client.get(f"/api/v1/{PAUSE}", {"grant_id": owner_grant}).json() == {"paused": False}

    # Revoking the grant mid-edit blocks saving without mutating live state.
    user.grants.filter(pk=owner_grant).update(active=False)
    revoked_save = owner_client.post(
        f"/api/v1/{MENU}",
        {"grant_id": owner_grant, **draft},
        content_type="application/json",
    )
    assert revoked_save.status_code in (401, 403)
    revoked_stock = owner_client.post(
        f"/api/v1/{STOCK}",
        {"grant_id": owner_grant, "item_id": str(item.pk), "in_stock": False},
        content_type="application/json",
    )
    assert revoked_stock.status_code in (401, 403)

    # Confirm unrevoked viewer sees unchanged state.
    other = _restaurant("ws-menu-other")[0]
    other_client = Client()
    other_user = employee("wm-other-owner@example.test", "restaurant", restaurant=other, member_role="owner")
    other_grant = login(other_client, other_user.email)["grants"][0]["id"]
    assert post(other_client, "workspace/select", grant_id=other_grant).status_code == 200
    assert other_client.get(f"/api/v1/{MENU}", {"grant_id": owner_grant}).status_code == 403
