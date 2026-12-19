from decimal import Decimal
from secrets import token_urlsafe

import pyotp
import pytest
from django.test import Client

from apps.accounts.models import OperatorEvent, User
from apps.delivery.models import DeliveryZone

from ...models import MenuSection, Restaurant
from ...models.placements import HomePlacement

pytestmark = pytest.mark.django_db

FEATURED = "/api/v1/discovery/featured"
PLACEMENTS = "/api/v1/discovery/placements"
ORDER = "/api/v1/discovery/placements/order"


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
    return client, grant, headers


def _customer_client(email):
    password = token_urlsafe()
    person = User.objects.create_user(email, password, is_verified=True, language="en")
    grant = person.grants.create(role="customer")
    client = Client()
    assert (
        client.post(
            "/api/v1/auth/login",
            {"email": email, "password": password},
            content_type="application/json",
        ).status_code
        == 200
    )
    return client, grant


def test_unauthorized_users_cannot_manage_placements():
    restaurant = _make_restaurant("olive-cafe", "مقهى الزيتون", "Olive Cafe")
    anon = Client()
    assert anon.get(PLACEMENTS).status_code == 401
    assert (
        anon.post(
            PLACEMENTS,
            {"target_type": "restaurant", "target_id": str(restaurant.pk)},
            content_type="application/json",
        ).status_code
        == 401
    )

    customer, c_grant = _customer_client("cust@example.com")
    assert customer.get(PLACEMENTS, {"grant_id": c_grant.pk}).status_code == 403
    assert (
        customer.post(
            PLACEMENTS,
            {
                "grant_id": c_grant.pk,
                "target_type": "restaurant",
                "target_id": str(restaurant.pk),
            },
            content_type="application/json",
        ).status_code
        == 403
    )

    support, s_grant, _ = _platform_client("support@example.com", support=True)
    assert support.get(PLACEMENTS, {"grant_id": s_grant.pk}).status_code == 403
    assert (
        support.post(
            PLACEMENTS,
            {
                "grant_id": s_grant.pk,
                "target_type": "restaurant",
                "target_id": str(restaurant.pk),
            },
            content_type="application/json",
        ).status_code
        == 403
    )

    no_mfa, m_grant, _ = _platform_client("nomfa@example.com", mfa=False, operations=True)
    assert no_mfa.get(PLACEMENTS, {"grant_id": m_grant.pk}).status_code == 403

    # Cookie-based editor mutation without CSRF token is rejected.
    editor, e_grant, _ = _platform_client(
        "csrf@example.com", enforce_csrf_checks=True, operations=True
    )
    assert (
        editor.post(
            PLACEMENTS,
            {
                "grant_id": e_grant.pk,
                "target_type": "restaurant",
                "target_id": str(restaurant.pk),
            },
            content_type="application/json",
        ).status_code
        == 403
    )


def test_editor_can_add_order_and_remove_placements_with_audit():
    cafe = _make_restaurant("olive-cafe", "مقهى الزيتون", "Olive Cafe")
    dish = _make_dish(cafe, "كنافة", "Knafeh")
    editor, grant, headers = _platform_client("editor@example.com", operations=True)

    # Add restaurant and product
    first = editor.post(
        PLACEMENTS,
        {"grant_id": grant.pk, "target_type": "restaurant", "target_id": str(cafe.pk)},
        content_type="application/json",
        **headers,
    )
    assert first.status_code == 201, first.content
    p1 = first.json()["id"]

    # Duplicate target rejected
    dup = editor.post(
        PLACEMENTS,
        {"grant_id": grant.pk, "target_type": "restaurant", "target_id": str(cafe.pk)},
        content_type="application/json",
        **headers,
    )
    assert dup.status_code == 409

    # Missing target rejected
    missing = editor.post(
        PLACEMENTS,
        {
            "grant_id": grant.pk,
            "target_type": "restaurant",
            "target_id": "00000000-0000-0000-0000-000000000001",
        },
        content_type="application/json",
        **headers,
    )
    assert missing.status_code == 404

    second = editor.post(
        PLACEMENTS,
        {"grant_id": grant.pk, "target_type": "product", "target_id": str(dish.pk)},
        content_type="application/json",
        **headers,
    )
    assert second.status_code == 201, second.content
    p2 = second.json()["id"]

    listed = editor.get(PLACEMENTS, {"grant_id": grant.pk})
    assert listed.status_code == 200
    assert [row["id"] for row in listed.json()["items"]] == [p1, p2]

    # Reorder: product first, restaurant second
    reordered = editor.post(
        ORDER,
        {"grant_id": grant.pk, "ids": [p2, p1]},
        content_type="application/json",
        **headers,
    )
    assert reordered.status_code == 200
    assert [row["id"] for row in reordered.json()["items"]] == [p2, p1]

    # Invalid reorder rejected
    assert (
        editor.post(
            ORDER,
            {"grant_id": grant.pk, "ids": [p2, p2]},
            content_type="application/json",
            **headers,
        ).status_code
        == 400
    )

    # Delete first placement
    removed = editor.post(
        f"{PLACEMENTS}/remove",
        {"grant_id": grant.pk, "placement_id": p1},
        content_type="application/json",
        **headers,
    )
    assert removed.status_code == 200
    assert list(HomePlacement.objects.values_list("id", flat=True)) == [
        HomePlacement.objects.get(pk=p2).pk
    ]
    assert OperatorEvent.objects.filter(action="placement_add").count() == 2
    assert OperatorEvent.objects.filter(action="placement_order").count() == 1
    assert OperatorEvent.objects.filter(action="placement_remove").count() == 1


def test_featured_preserves_order_omits_hidden_and_unserviceable_and_no_fake_metrics():
    in_zone = _make_restaurant("in-zone", "داخل النطاق", "In Zone")
    _make_zone(in_zone, south="31.0", north="32.0", west="34.0", east="35.0")
    visible_dish = _make_dish(in_zone, "شاورما", "Shawarma")
    hidden_dish = _make_dish(in_zone, "مخفي", "Hidden", visible=False)
    hidden_rest = _make_restaurant("hidden-rest", "مخفي", "Hidden Rest", visible=False)
    out_of_zone = _make_restaurant("out-zone", "خارج النطاق", "Out Zone")
    _make_zone(out_of_zone, south="40.0", north="41.0", west="40.0", east="41.0")

    HomePlacement.objects.create(target_type="product", target_id=visible_dish.pk, sort_order=0)
    HomePlacement.objects.create(target_type="product", target_id=hidden_dish.pk, sort_order=1)
    HomePlacement.objects.create(target_type="restaurant", target_id=hidden_rest.pk, sort_order=2)
    HomePlacement.objects.create(target_type="restaurant", target_id=out_of_zone.pk, sort_order=3)
    HomePlacement.objects.create(target_type="restaurant", target_id=in_zone.pk, sort_order=4)

    anon = Client()
    # Invalid location / limit
    assert anon.get(FEATURED, {"latitude": "31.5"}).status_code == 400
    assert anon.get(FEATURED, {"latitude": "99", "longitude": "34.5"}).status_code == 400
    assert anon.get(FEATURED, {"limit": "0"}).status_code == 400
    assert anon.get(FEATURED, {"limit": "51"}).status_code == 400

    # Without location: hidden targets omitted, serviceable ones kept in exact editor order
    response = anon.get(FEATURED)
    assert response.status_code == 200
    assert response["Cache-Control"] == "no-store"
    items = response.json()["items"]
    assert [(item["type"], item["id"]) for item in items] == [
        ("product", str(visible_dish.pk)),
        ("restaurant", str(out_of_zone.pk)),
        ("restaurant", str(in_zone.pk)),
    ]

    # With location: out_of_zone omitted, editor order preserved
    located = anon.get(FEATURED, {"latitude": "31.5", "longitude": "34.5"})
    assert located.status_code == 200
    located_items = located.json()["items"]
    assert [(item["type"], item["id"]) for item in located_items] == [
        ("product", str(visible_dish.pk)),
        ("restaurant", str(in_zone.pk)),
    ]

    # No fabricated metrics on any item
    forbidden = {"rating", "review_count", "order_count", "most_ordered", "eta", "offer", "rank"}
    for item in located_items:
        assert forbidden.isdisjoint(item.keys())

    # Limit works
    limited = anon.get(FEATURED, {"latitude": "31.5", "longitude": "34.5", "limit": "1"})
    assert limited.status_code == 200
    assert len(limited.json()["items"]) == 1
