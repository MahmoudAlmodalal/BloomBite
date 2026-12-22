"""Security, scope, MFA, CSRF, revocation, and OpenAPI SPEC contract tests for /api/v1/workspace/{menu,stock,hours,pause}."""

import json
from decimal import Decimal
from io import BytesIO

import pyotp
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client
from jsonschema import Draft202012Validator, FormatChecker
from PIL import Image

from apps.catalog.models import MenuItem, MenuSection, Restaurant, RestaurantApplication
from apps.catalog.tests.api.helpers import SPEC
from apps.delivery.models import Driver

from .test_lifecycle import PASSWORD, employee, login, post

pytestmark = pytest.mark.django_db

MENU = "workspace/menu"
PUBLISH = "workspace/menu/publish"
PHOTO = "workspace/menu/photo"
STOCK = "workspace/stock"
HOURS = "workspace/hours"
PAUSE = "workspace/pause"


def _check_schema(payload, schema):
    Draft202012Validator(
        {"components": SPEC["components"], **schema},
        format_checker=FormatChecker(),
    ).validate(payload)


def _assert_private(response):
    assert {"private", "no-store"} <= {
        token.strip().lower() for token in response["Cache-Control"].split(",")
    }


def _validate_request(route, method, payload):
    schema = SPEC["paths"][f"/{route}"][method]["requestBody"]["content"]["application/json"][
        "schema"
    ]
    _check_schema(payload, schema)


def _validate_response(response, route, method, status):
    assert response.status_code == status, response.content
    _assert_private(response)
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    definition = SPEC["paths"][f"/{route}"][method]["responses"][str(status)]
    data = response.json()
    _check_schema(data, definition["content"]["application/json"]["schema"])
    return data


def _post_json(client, route, payload, *, validate_request=True, **headers):
    if validate_request:
        _validate_request(route, "post", payload)
    return client.post(
        f"/api/v1/{route}",
        data=json.dumps(payload),
        content_type="application/json",
        **headers,
    )


def _png_file(name="dish.png", color="red"):
    stream = BytesIO()
    Image.new("RGB", (16, 16), color).save(stream, "PNG")
    return SimpleUploadedFile(name, stream.getvalue(), "image/png")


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
    _assert_private(response)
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
        secret = client.post(
            "/api/v1/auth/mfa/enroll", {}, content_type="application/json"
        ).json()["secret"]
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
        menu_data = _validate_response(menu_res, MENU, "get", 200 if can_menu else 403)

        _validate_response(client.get(f"/api/v1/{STOCK}", {"grant_id": grant_id}), STOCK, "get", 200)
        _validate_response(
            client.get(f"/api/v1/{HOURS}", {"grant_id": grant_id}),
            HOURS,
            "get",
            200 if can_owner else 403,
        )
        _validate_response(
            client.get(f"/api/v1/{PAUSE}", {"grant_id": grant_id}),
            PAUSE,
            "get",
            200 if can_owner else 403,
        )

        stock_post = _post_json(
            client, STOCK, {"grant_id": grant_id, "item_id": str(item.pk), "in_stock": True}
        )
        _validate_response(stock_post, STOCK, "post", 200)

        pause_post = _post_json(client, PAUSE, {"grant_id": grant_id, "paused": False})
        _validate_response(pause_post, PAUSE, "post", 200 if can_owner else 403)

        hours_post = _post_json(
            client,
            HOURS,
            {
                "grant_id": grant_id,
                "revision": 0,
                "timezone": "UTC",
                "weekly": [{"start": "00:00", "end": "00:00"}] * 7,
                "exceptions": {},
            },
        )
        _validate_response(hours_post, HOURS, "post", 200 if can_owner else 403)

        publish_post = _post_json(
            client,
            PUBLISH,
            {"grant_id": grant_id, "revision": menu_data["revision"] if can_menu else 1},
        )
        _validate_response(publish_post, PUBLISH, "post", 200 if can_menu else 403)

        photo_get = client.get(f"/api/v1/{PHOTO}", {"grant_id": grant_id, "item_id": str(item.pk)})
        _validate_response(photo_get, PHOTO, "get", 404 if can_menu else 403)


def test_customer_driver_and_platform_sessions_denied_even_with_mfa():
    restaurant, item = _restaurant("ws-menu-denied")
    _, owner_client, owner_grant = _select_role(
        "wm-target-owner@example.test", "restaurant", restaurant=restaurant, member_role="owner"
    )
    _validate_response(
        owner_client.get(f"/api/v1/{MENU}", {"grant_id": owner_grant}), MENU, "get", 200
    )

    for idx, (role, mfa) in enumerate(
        (("customer", False), ("driver", False), ("platform", False), ("platform", True))
    ):
        _, actor, _ = _select_role(f"wm-denied-{idx}@example.test", role, mfa=mfa)
        for route in (MENU, STOCK, HOURS, PAUSE):
            _validate_response(
                actor.get(f"/api/v1/{route}", {"grant_id": owner_grant}), route, "get", 403
            )
        _validate_response(
            actor.get(f"/api/v1/{PHOTO}", {"grant_id": owner_grant, "item_id": str(item.pk)}),
            PHOTO,
            "get",
            403,
        )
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
            _validate_response(_post_json(actor, route, payload), route, "post", 403)


def test_csrf_identity_header_and_revoked_grant_block_writes():
    restaurant, item = _restaurant("ws-menu-csrf")
    user, owner_client, owner_grant = _select_role(
        "wm-csrf-owner@example.test", "restaurant", restaurant=restaurant, member_role="owner"
    )
    draft = _validate_response(
        owner_client.get(f"/api/v1/{MENU}", {"grant_id": owner_grant}), MENU, "get", 200
    )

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
        assert _post_json(no_csrf, route, payload).status_code == 403
    assert (
        no_csrf.post(
            f"/api/v1/{PHOTO}",
            {
                "grant_id": owner_grant,
                "revision": draft["revision"],
                "item_id": str(item.pk),
                "photo": _png_file(),
            },
        ).status_code
        == 403
    )

    # Mismatched X-Identity-ID must be rejected 401 matching SPEC.
    mismatch = _post_json(
        owner_client,
        PAUSE,
        {"grant_id": owner_grant, "paused": True},
        HTTP_X_IDENTITY_ID=str(user.pk + 999),
    )
    _validate_response(mismatch, PAUSE, "post", 401)
    assert _validate_response(
        owner_client.get(f"/api/v1/{PAUSE}", {"grant_id": owner_grant}), PAUSE, "get", 200
    ) == {"paused": False}

    # Revoking the grant mid-edit blocks saving without mutating live state.
    user.grants.filter(pk=owner_grant).update(active=False)
    revoked_save = _post_json(owner_client, MENU, {"grant_id": owner_grant, **draft})
    assert revoked_save.status_code in (401, 403)
    _validate_response(revoked_save, MENU, "post", revoked_save.status_code)

    revoked_stock = _post_json(
        owner_client, STOCK, {"grant_id": owner_grant, "item_id": str(item.pk), "in_stock": False}
    )
    assert revoked_stock.status_code in (401, 403)
    _validate_response(revoked_stock, STOCK, "post", revoked_stock.status_code)

    # Confirm unrevoked viewer sees unchanged state and cross-grant access is 403.
    other = _restaurant("ws-menu-other")[0]
    other_client = Client()
    other_user = employee(
        "wm-other-owner@example.test", "restaurant", restaurant=other, member_role="owner"
    )
    other_grant = login(other_client, other_user.email)["grants"][0]["id"]
    assert post(other_client, "workspace/select", grant_id=other_grant).status_code == 200
    _validate_response(
        other_client.get(f"/api/v1/{MENU}", {"grant_id": owner_grant}), MENU, "get", 403
    )


def test_menu_photo_and_error_shapes_match_openapi_spec(settings):
    restaurant, item = _restaurant("ws-menu-contract")
    _, owner_client, owner_grant = _select_role(
        "wm-contract-owner@example.test", "restaurant", restaurant=restaurant, member_role="owner"
    )

    # Method not allowed on POST-only publish endpoint.
    _validate_response(owner_client.get(f"/api/v1/{PUBLISH}"), PUBLISH, "post", 405)

    # Bad query params return 400 invalid.
    _validate_response(
        owner_client.get(f"/api/v1/{MENU}", {"grant_id": owner_grant, "extra": "1"}),
        MENU,
        "get",
        400,
    )

    # Upload private draft photo, preview JPEG, reject stale revision and invalid bytes.
    draft = _validate_response(
        owner_client.get(f"/api/v1/{MENU}", {"grant_id": owner_grant}), MENU, "get", 200
    )
    uploaded = owner_client.post(
        f"/api/v1/{PHOTO}",
        {
            "grant_id": owner_grant,
            "revision": draft["revision"],
            "item_id": str(item.pk),
            "photo": _png_file(),
        },
    )
    updated = _validate_response(uploaded, PHOTO, "post", 200)

    preview_photo = owner_client.get(
        f"/api/v1/{PHOTO}", {"grant_id": owner_grant, "item_id": str(item.pk)}
    )
    assert preview_photo.status_code == 200
    assert preview_photo["Content-Type"] == "image/jpeg"
    assert preview_photo["X-Content-Type-Options"] == "nosniff"
    _assert_private(preview_photo)

    stale_photo = owner_client.post(
        f"/api/v1/{PHOTO}",
        {
            "grant_id": owner_grant,
            "revision": draft["revision"],
            "item_id": str(item.pk),
            "photo": _png_file(color="blue"),
        },
    )
    _validate_response(stale_photo, PHOTO, "post", 409)

    bad_photo = owner_client.post(
        f"/api/v1/{PHOTO}",
        {
            "grant_id": owner_grant,
            "revision": updated["revision"],
            "item_id": str(item.pk),
            "photo": SimpleUploadedFile("bad.png", b"not-an-image", "image/png"),
        },
    )
    _validate_response(bad_photo, PHOTO, "post", 400)

    original_origin = settings.CATALOG_MEDIA_ORIGIN
    settings.CATALOG_MEDIA_ORIGIN = "http://insecure.example"
    unavailable_photo = owner_client.post(
        f"/api/v1/{PHOTO}",
        {
            "grant_id": owner_grant,
            "revision": updated["revision"],
            "item_id": str(item.pk),
            "photo": _png_file(color="green"),
        },
    )
    _validate_response(unavailable_photo, PHOTO, "post", 503)

    # Restore origin and verify invalid price / incomplete publish / not_approved / stale revision shapes.
    settings.CATALOG_MEDIA_ORIGIN = original_origin
    bad_price = json.loads(json.dumps(updated))
    bad_price["sections"][0]["items"][0]["price"]["amount"] = "12.5"
    _validate_response(
        _post_json(
            owner_client, MENU, {"grant_id": owner_grant, **bad_price}, validate_request=False
        ),
        MENU,
        "post",
        400,
    )

    incomplete = json.loads(json.dumps(updated))
    incomplete["sections"][0]["items"][0]["name"]["ar"] = " "
    saved_incomplete = _validate_response(
        _post_json(owner_client, MENU, {"grant_id": owner_grant, **incomplete}),
        MENU,
        "post",
        200,
    )
    assert (
        _validate_response(
            _post_json(
                owner_client,
                PUBLISH,
                {"grant_id": owner_grant, "revision": saved_incomplete["revision"]},
            ),
            PUBLISH,
            "post",
            400,
        )["error"]
        == "incomplete_menu"
    )
    _validate_response(
        _post_json(owner_client, MENU, {"grant_id": owner_grant, **updated}),
        MENU,
        "post",
        409,
    )

    restaurant.suspended = True
    restaurant.save(update_fields=["suspended"])
    assert (
        _validate_response(
            _post_json(
                owner_client,
                PUBLISH,
                {"grant_id": owner_grant, "revision": saved_incomplete["revision"]},
            ),
            PUBLISH,
            "post",
            403,
        )["error"]
        == "not_approved"
    )
