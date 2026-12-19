from decimal import Decimal
from secrets import token_urlsafe

import pyotp
import pytest
from django.test import Client

from apps.accounts.models import OperatorEvent, User
from apps.delivery.models import DeliveryZone

from ...models import MenuSection, Restaurant

pytestmark = pytest.mark.django_db

PUBLIC = "/api/v1/discovery/categories"
MANAGE = "/api/v1/platform/categories"
UPDATE = "/api/v1/platform/categories/update"
DELETE = "/api/v1/platform/categories/delete"
ORDER = "/api/v1/platform/categories/order"
ASSIGN = "/api/v1/platform/categories/assignments"
UNASSIGN = "/api/v1/platform/categories/assignments/remove"
MOVE = "/api/v1/platform/categories/assignments/move"
ASSIGN_ORDER = "/api/v1/platform/categories/assignments/order"


def _make_restaurant(slug, name_ar, name_en, *, visible=True, suspended=False):
    return Restaurant.objects.create(
        slug=slug,
        sort_order=10,
        name_ar=name_ar,
        name_en=name_en,
        description_ar="وصف المطعم",
        description_en="Restaurant description",
        is_visible=visible,
        suspended=suspended,
    )


def _make_dish(restaurant, name_ar, name_en, *, visible=True, amount="12.50"):
    section = MenuSection.objects.create(
        restaurant=restaurant,
        sort_order=10,
        name_ar="القسم",
        name_en="Section",
        is_visible=True,
    )
    return section.items.create(
        sort_order=10,
        name_ar=name_ar,
        name_en=name_en,
        description_ar="طبق",
        description_en="Dish",
        price_amount=Decimal(amount),
        currency="ILS",
        is_visible=visible,
    )


def _make_zone(restaurant, *, south="31.0", north="32.0", west="34.0", east="35.0"):
    area = DeliveryZone.objects.create(
        restaurant=restaurant,
        name="Centre",
        south=south,
        north=north,
        west=west,
        east=east,
        priority=1,
        enabled=True,
        selected_mode="merchant",
    )
    area.options.create(
        mode="merchant", enabled=True, fee="4.50", minimum_subtotal="20.00", currency="ILS"
    )
    return area


def _platform_client(email, *, mfa=True, enforce_csrf_checks=False, **permissions):
    password = token_urlsafe()
    person = User.objects.create_user(email, password, is_verified=True, language="en")
    grant = person.grants.create(role="platform", **permissions)
    client = Client(enforce_csrf_checks=enforce_csrf_checks)

    csrf = client.get("/api/v1/auth/csrf").json()["csrfToken"]
    headers = {"HTTP_X_CSRFTOKEN": csrf}
    assert (
        client.post(
            "/api/v1/auth/login",
            {"email": email, "password": password},
            content_type="application/json",
            **headers,
        ).status_code
        == 200
    )
    csrf = client.get("/api/v1/auth/csrf").json()["csrfToken"]
    headers = {"HTTP_X_CSRFTOKEN": csrf}
    if mfa:
        secret = client.post(
            "/api/v1/auth/mfa/enroll", {}, content_type="application/json", **headers
        ).json()["secret"]
        assert (
            client.post(
                "/api/v1/auth/mfa/verify",
                {"code": pyotp.TOTP(secret).now()},
                content_type="application/json",
                **headers,
            ).status_code
            == 200
        )
        assert (
            client.post(
                "/api/v1/workspace/select",
                {"grant_id": grant.pk},
                content_type="application/json",
                **headers,
            ).status_code
            == 200
        )
        csrf = client.get("/api/v1/auth/csrf").json()["csrfToken"]
        headers = {"HTTP_X_CSRFTOKEN": csrf}
    return client, grant, headers


def _post(client, url, payload, headers):
    return client.post(url, payload, content_type="application/json", **headers)


def test_unauthorized_category_changes_rejected(client):
    res = client.post(
        MANAGE,
        {"slug": "pizza", "name_ar": "بيتزا", "name_en": "Pizza"},
        content_type="application/json",
    )
    assert res.status_code == 401

    support_client, support_grant, support_headers = _platform_client(
        "support@example.test", support=True
    )
    res = _post(
        support_client,
        MANAGE,
        {"grant_id": support_grant.pk, "slug": "pizza", "name_ar": "بيتزا", "name_en": "Pizza"},
        support_headers,
    )
    assert res.status_code == 403

    nomfa_client, nomfa_grant, nomfa_headers = _platform_client(
        "nomfa@example.test", mfa=False, operations=True
    )
    res = _post(
        nomfa_client,
        MANAGE,
        {"grant_id": nomfa_grant.pk, "slug": "pizza", "name_ar": "بيتزا", "name_en": "Pizza"},
        nomfa_headers,
    )
    assert res.status_code == 403

    ops_client, ops_grant, _ = _platform_client(
        "csrf@example.test", enforce_csrf_checks=True, operations=True
    )
    res = ops_client.post(
        MANAGE,
        {"grant_id": ops_grant.pk, "slug": "pizza", "name_ar": "بيتزا", "name_en": "Pizza"},
        content_type="application/json",
    )
    assert res.status_code == 403


def test_create_reorder_reassign_unpublish_and_location_filtering(client):
    editor, grant, headers = _platform_client("editor@example.test", operations=True)
    r_near = _make_restaurant("near-kitchen", "مطبخ قريب", "Near Kitchen")
    r_far = _make_restaurant("far-kitchen", "مطبخ بعيد", "Far Kitchen")
    dish_near = _make_dish(r_near, "بيتزا مارغريتا", "Margherita Pizza")
    _make_zone(r_near, south="31.4", north="31.6", west="34.4", east="34.6")
    _make_zone(r_far, south="32.4", north="32.6", west="35.4", east="35.6")

    cat_a = _post(
        editor,
        MANAGE,
        {"grant_id": grant.pk, "slug": "pizza", "name_ar": "بيتزا", "name_en": "Pizza"},
        headers,
    )
    assert cat_a.status_code == 201
    cat_a_id = cat_a.json()["id"]

    cat_b = _post(
        editor,
        MANAGE,
        {"grant_id": grant.pk, "slug": "burgers", "name_ar": "برجر", "name_en": "Burgers"},
        headers,
    )
    assert cat_b.status_code == 201
    cat_b_id = cat_b.json()["id"]

    # Empty categories are omitted from public reads.
    public = client.get(PUBLIC)
    assert public.status_code == 200
    assert public.json() == {"items": []}

    # Assign dish and far restaurant to pizza, near restaurant to burgers.
    a1 = _post(
        editor,
        ASSIGN,
        {
            "grant_id": grant.pk,
            "category_id": cat_a_id,
            "target_type": "product",
            "target_id": str(dish_near.pk),
            "sort_order": 1,
        },
        headers,
    )
    assert a1.status_code == 201
    a2 = _post(
        editor,
        ASSIGN,
        {
            "grant_id": grant.pk,
            "category_id": cat_a_id,
            "target_type": "restaurant",
            "target_id": str(r_far.pk),
            "sort_order": 2,
        },
        headers,
    )
    assert a2.status_code == 201
    a3 = _post(
        editor,
        ASSIGN,
        {
            "grant_id": grant.pk,
            "category_id": cat_b_id,
            "target_type": "restaurant",
            "target_id": str(r_near.pk),
            "sort_order": 1,
        },
        headers,
    )
    assert a3.status_code == 201

    # Configured order: pizza then burgers.
    public = client.get(PUBLIC)
    assert [c["slug"] for c in public.json()["items"]] == ["pizza", "burgers"]
    assert [i["id"] for i in public.json()["items"][0]["items"]] == [
        str(dish_near.pk),
        str(r_far.pk),
    ]

    # Reorder categories: burgers before pizza.
    reordered = _post(
        editor,
        ORDER,
        {"grant_id": grant.pk, "ids": [cat_b_id, cat_a_id]},
        headers,
    )
    assert reordered.status_code == 200
    public = client.get(PUBLIC)
    assert [c["slug"] for c in public.json()["items"]] == ["burgers", "pizza"]

    # Reorder listings inside pizza.
    reordered_items = _post(
        editor,
        ASSIGN_ORDER,
        {
            "grant_id": grant.pk,
            "category_id": cat_a_id,
            "assignment_ids": [a2.json()["id"], a1.json()["id"]],
        },
        headers,
    )
    assert reordered_items.status_code == 200
    single = client.get(PUBLIC, {"slug": "pizza"})
    assert single.status_code == 200
    assert [i["id"] for i in single.json()["items"][0]["items"]] == [
        str(r_far.pk),
        str(dish_near.pk),
    ]

    # Location filter excludes unserviceable far restaurant.
    located = client.get(PUBLIC, {"latitude": "31.5", "longitude": "34.5"})
    assert located.status_code == 200
    pizza_at_loc = next(c for c in located.json()["items"] if c["slug"] == "pizza")
    assert [i["id"] for i in pizza_at_loc["items"]] == [str(dish_near.pk)]

    # Reassign near restaurant from burgers to pizza -> burgers becomes empty and is omitted.
    moved = _post(
        editor,
        MOVE,
        {
            "grant_id": grant.pk,
            "from_category_id": cat_b_id,
            "to_category_id": cat_a_id,
            "target_type": "restaurant",
            "target_id": str(r_near.pk),
        },
        headers,
    )
    assert moved.status_code == 200
    public = client.get(PUBLIC)
    assert [c["slug"] for c in public.json()["items"]] == ["pizza"]
    assert client.get(PUBLIC, {"slug": "burgers"}).status_code == 404

    # Unpublishing the last listings in pizza omits pizza from public reads.
    r_near.is_visible = False
    r_near.save(update_fields=["is_visible"])
    r_far.is_visible = False
    r_far.save(update_fields=["is_visible"])
    public = client.get(PUBLIC)
    assert public.json() == {"items": []}

    # Audit trail recorded.
    assert OperatorEvent.objects.filter(action="category_create").count() == 2
    assert OperatorEvent.objects.filter(action="category_order").count() == 1
    assert OperatorEvent.objects.filter(action="category_assign_move").count() == 1
