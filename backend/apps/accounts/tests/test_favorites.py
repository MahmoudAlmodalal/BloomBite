import uuid
from decimal import Decimal

import pytest
from django.test import Client

from apps.catalog.models import MenuItem, MenuSection, OrderingPause, Restaurant, SoldOut
from apps.delivery.models import DeliveryOption, DeliveryZone

from ..models import User
from ..models.favorites import Favorite

FAVORITES = "/api/v1/account/favorites"
CSRF = "/api/v1/auth/csrf"
LOGIN = "/api/v1/auth/login"
NATIVE_LOGIN = "/api/v1/auth/native-login"
LOGOUT = "/api/v1/auth/logout"


def _csrf_token(client):
    response = client.get(CSRF)
    assert response.status_code == 200
    return response.json()["csrfToken"]


def _web_client_for(creds):
    client = Client(enforce_csrf_checks=True)
    token = _csrf_token(client)
    response = client.post(
        LOGIN,
        creds,
        content_type="application/json",
        HTTP_X_CSRFTOKEN=token,
    )
    assert response.status_code == 200
    # Login rotates the CSRF token.
    client.defaults["HTTP_X_CSRFTOKEN"] = _csrf_token(client)
    return client


def _native_client_for(creds):
    response = Client().post(NATIVE_LOGIN, creds, content_type="application/json")
    assert response.status_code == 200
    return Client(HTTP_AUTHORIZATION="Bearer " + response.json()["token"])


def _post(client, **data):
    return client.post(FAVORITES, data, content_type="application/json")


def _create_restaurant(
    *,
    slug="zaatar-house",
    name_ar="بيت الزعتر",
    name_en="Zaatar House",
    description_ar="مخبوزات طازجة يوميا",
    description_en="Fresh daily bakery",
    cover_url="https://cdn.example.test/zaatar.jpg",
    is_visible=True,
    suspended=False,
    sort_order=10,
):
    return Restaurant.objects.create(
        slug=slug,
        sort_order=sort_order,
        name_ar=name_ar,
        name_en=name_en,
        description_ar=description_ar,
        description_en=description_en,
        cover_url=cover_url,
        is_visible=is_visible,
        suspended=suspended,
    )


def _create_product(
    restaurant,
    *,
    section_visible=True,
    section_name_ar="مناقيش",
    section_name_en="Manakeesh",
    name_ar="مناقيش زعتر",
    name_en="Zaatar Manakeesh",
    description_ar="مخبوزة بالفرن الحجري",
    description_en="Stone oven baked",
    price_amount=Decimal("18.50"),
    currency="ILS",
    image_url="https://cdn.example.test/manakeesh.jpg",
    is_visible=True,
    sort_order=10,
):
    section = MenuSection.objects.create(
        restaurant=restaurant,
        sort_order=sort_order,
        name_ar=section_name_ar,
        name_en=section_name_en,
        is_visible=section_visible,
    )
    item = MenuItem.objects.create(
        section=section,
        sort_order=sort_order,
        name_ar=name_ar,
        name_en=name_en,
        description_ar=description_ar,
        description_en=description_en,
        price_amount=price_amount,
        currency=currency,
        image_url=image_url,
        is_visible=is_visible,
    )
    return section, item


def _add_delivery_zone(restaurant, *, south, north, west, east, currency="ILS"):
    zone = DeliveryZone.objects.create(
        restaurant=restaurant,
        name="Central",
        south=Decimal(south),
        north=Decimal(north),
        west=Decimal(west),
        east=Decimal(east),
        priority=10,
        enabled=True,
        selected_mode="merchant",
    )
    DeliveryOption.objects.create(
        zone=zone,
        mode="merchant",
        enabled=True,
        fee=Decimal("5.00"),
        minimum_subtotal=Decimal("20.00"),
        currency=currency,
    )
    return zone


@pytest.fixture
def devices(db, settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    settings.CATALOG_CURRENCIES = ["ILS"]
    creds = {"email": "nadia@example.test", "password": "private sample"}
    user = User.objects.create_user(**creds, is_verified=True)
    user.grants.create(role="customer")
    web = _web_client_for(creds)
    native = _native_client_for(creds)
    return user, web, native


@pytest.fixture
def other_customer(db, settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    creds = {"email": "omar@example.test", "password": "other private sample"}
    user = User.objects.create_user(**creds, is_verified=True)
    user.grants.create(role="customer")
    client = _web_client_for(creds)
    return user, client


@pytest.fixture
def catalog(db, settings):
    settings.CATALOG_CURRENCIES = ["ILS"]
    restaurant = _create_restaurant()
    section, product = _create_product(restaurant)
    return restaurant, section, product


def test_guest_is_unauthorized(db, catalog):
    restaurant, _, product = catalog
    guest = Client()
    assert guest.get(FAVORITES).status_code == 401
    assert (
        _post(
            guest, action="save", target_type="restaurant", target_id=str(restaurant.pk)
        ).status_code
        == 401
    )
    assert (
        _post(guest, action="save", target_type="product", target_id=str(product.pk)).status_code
        == 401
    )


def test_non_customer_grant_is_forbidden(db, settings, catalog):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    restaurant, _, _ = catalog
    creds = {"email": "driver@example.test", "password": "driver password"}
    user = User.objects.create_user(**creds, is_verified=True)
    user.grants.create(role="driver")
    native = _native_client_for(creds)
    assert native.get(FAVORITES).status_code == 403
    assert (
        _post(
            native, action="save", target_type="restaurant", target_id=str(restaurant.pk)
        ).status_code
        == 403
    )


def test_web_cookie_post_requires_csrf(devices, catalog):
    _, web, _ = devices
    restaurant, _, _ = catalog
    unprotected = Client(enforce_csrf_checks=True)
    unprotected.cookies = web.cookies
    response = _post(
        unprotected, action="save", target_type="restaurant", target_id=str(restaurant.pk)
    )
    assert response.status_code == 403


def test_save_deduplicates_and_syncs_both_target_types_bidirectionally(devices, catalog):
    user, web, native = devices
    restaurant, _, product = catalog

    # Save restaurant on web.
    r1 = _post(web, action="save", target_type="restaurant", target_id=str(restaurant.pk))
    assert r1.status_code == 200
    assert "no-store" in r1["Cache-Control"]

    # Duplicate save with uppercase UUID on native still produces a single row.
    r2 = _post(
        native, action="save", target_type="restaurant", target_id=str(restaurant.pk).upper()
    )
    assert r2.status_code == 200
    assert len(r2.json()["favorites"]) == 1
    assert Favorite.objects.filter(owner=user).count() == 1

    # Save product on native -> visible on web.
    r3 = _post(native, action="save", target_type="product", target_id=str(product.pk))
    assert r3.status_code == 200
    web_get = web.get(FAVORITES)
    assert web_get.status_code == 200
    assert "no-store" in web_get["Cache-Control"]
    items = web_get.json()["favorites"]
    assert [(e["target_type"], e["target_id"], e["available"]) for e in items] == [
        ("product", str(product.pk), True),
        ("restaurant", str(restaurant.pk), True),
    ]
    assert items[0]["target"] == {
        "type": "product",
        "id": str(product.pk),
        "restaurant": {
            "id": str(restaurant.pk),
            "slug": restaurant.slug,
            "name": {"ar": restaurant.name_ar, "en": restaurant.name_en},
        },
        "name": {"ar": product.name_ar, "en": product.name_en},
        "description": {"ar": product.description_ar, "en": product.description_en},
        "price": {"amount": "18.50", "currency": "ILS"},
        "image_url": product.image_url,
        "requires_choices": False,
        "availability": {"open": True, "paused": False, "in_stock": True},
    }
    assert items[1]["target"] == {
        "type": "restaurant",
        "id": str(restaurant.pk),
        "slug": restaurant.slug,
        "name": {"ar": restaurant.name_ar, "en": restaurant.name_en},
        "description": {"ar": restaurant.description_ar, "en": restaurant.description_en},
        "image_url": restaurant.cover_url,
        "availability": {"open": True, "paused": False},
    }

    # Remove product on web -> disappears on native.
    r4 = _post(web, action="remove", target_type="product", target_id=str(product.pk))
    assert r4.status_code == 200
    native_items = native.get(FAVORITES).json()["favorites"]
    assert [(e["target_type"], e["target_id"]) for e in native_items] == [
        ("restaurant", str(restaurant.pk)),
    ]

    # Remove restaurant on native -> disappears on web.
    r5 = _post(native, action="remove", target_type="restaurant", target_id=str(restaurant.pk))
    assert r5.status_code == 200
    assert web.get(FAVORITES).json() == {"favorites": []}


def test_accounts_are_isolated(devices, other_customer, catalog):
    _, web, _ = devices
    _, other = other_customer
    restaurant, _, product = catalog

    assert (
        _post(
            web, action="save", target_type="restaurant", target_id=str(restaurant.pk)
        ).status_code
        == 200
    )
    assert (
        _post(web, action="save", target_type="product", target_id=str(product.pk)).status_code
        == 200
    )
    assert other.get(FAVORITES).json() == {"favorites": []}

    # Removing from another account does not affect the owner's favorites.
    assert (
        _post(
            other, action="remove", target_type="restaurant", target_id=str(restaurant.pk)
        ).status_code
        == 200
    )
    assert (
        _post(other, action="remove", target_type="product", target_id=str(product.pk)).status_code
        == 200
    )
    assert len(web.get(FAVORITES).json()["favorites"]) == 2


def test_hidden_or_suspended_targets_cannot_be_saved(devices):
    _, web, _ = devices
    hidden_restaurant = _create_restaurant(slug="secret-kitchen", is_visible=False)
    suspended_restaurant = _create_restaurant(slug="suspended-kitchen", suspended=True)
    _, hidden_item = _create_product(
        _create_restaurant(slug="open-kitchen"),
        is_visible=False,
        name_en="Secret Dish",
    )
    _, item_in_hidden_section = _create_product(
        _create_restaurant(slug="section-kitchen"),
        section_visible=False,
        name_en="Draft Section Dish",
    )

    for target_type, target_id in (
        ("restaurant", uuid.uuid4()),
        ("product", uuid.uuid4()),
        ("restaurant", hidden_restaurant.pk),
        ("restaurant", suspended_restaurant.pk),
        ("product", hidden_item.pk),
        ("product", item_in_hidden_section.pk),
    ):
        denied = _post(web, action="save", target_type=target_type, target_id=str(target_id))
        assert denied.status_code == 404
        assert denied.json() == {"error": "not_found"}


def test_hidden_restaurant_and_product_leak_no_details_and_remain_removable(devices, catalog):
    _, web, native = devices
    restaurant, _, product = catalog

    assert (
        _post(
            web, action="save", target_type="restaurant", target_id=str(restaurant.pk)
        ).status_code
        == 200
    )
    assert (
        _post(native, action="save", target_type="product", target_id=str(product.pk)).status_code
        == 200
    )

    # Hide the restaurant: both saved restaurant and product become unavailable with no leakage.
    restaurant.is_visible = False
    restaurant.save(update_fields=["is_visible"])

    response = native.get(FAVORITES)
    assert response.status_code == 200
    body = response.content.decode().lower()
    for secret in (
        "zaatar",
        "بيت الزعتر",
        "manakeesh",
        "مناقيش",
        "مخبوزات",
        "oven baked",
        "cdn.example.test",
        "18.50",
    ):
        assert secret not in body

    entries = response.json()["favorites"]
    assert [(e["target_type"], e["target_id"], e["available"], e["target"]) for e in entries] == [
        ("product", str(product.pk), False, None),
        ("restaurant", str(restaurant.pk), False, None),
    ]

    # Repeated save on an already-saved hidden entry deduplicates without leaking details.
    repeat = _post(web, action="save", target_type="restaurant", target_id=str(restaurant.pk))
    assert repeat.status_code == 200
    assert len(repeat.json()["favorites"]) == 2
    assert "zaatar" not in repeat.content.decode().lower()

    # Both unavailable entries remain removable from either device.
    assert (
        _post(
            native, action="remove", target_type="restaurant", target_id=str(restaurant.pk)
        ).status_code
        == 200
    )
    assert (
        _post(web, action="remove", target_type="product", target_id=str(product.pk)).status_code
        == 200
    )
    assert native.get(FAVORITES).json() == {"favorites": []}
    assert web.get(FAVORITES).json() == {"favorites": []}


def test_hidden_product_and_hidden_section_and_suspended_restaurant(devices, catalog):
    _, web, native = devices
    restaurant, section, product = catalog

    assert (
        _post(
            web, action="save", target_type="restaurant", target_id=str(restaurant.pk)
        ).status_code
        == 200
    )
    assert (
        _post(web, action="save", target_type="product", target_id=str(product.pk)).status_code
        == 200
    )

    # Hide product only: restaurant stays available, product becomes unavailable with no leakage.
    product.is_visible = False
    product.save(update_fields=["is_visible"])
    resp = native.get(FAVORITES)
    by_type = {e["target_type"]: e for e in resp.json()["favorites"]}
    assert by_type["restaurant"]["available"] is True
    assert by_type["product"]["available"] is False
    assert by_type["product"]["target"] is None
    assert "manakeesh" not in resp.content.decode().lower()

    # Restore product visibility, then hide its section.
    product.is_visible = True
    product.save(update_fields=["is_visible"])
    section.is_visible = False
    section.save(update_fields=["is_visible"])
    resp = web.get(FAVORITES)
    by_type = {e["target_type"]: e for e in resp.json()["favorites"]}
    assert by_type["restaurant"]["available"] is True
    assert by_type["product"]["available"] is False
    assert by_type["product"]["target"] is None
    assert "manakeesh" not in resp.content.decode().lower()

    # Restore section visibility, then suspend restaurant.
    section.is_visible = True
    section.save(update_fields=["is_visible"])
    restaurant.suspended = True
    restaurant.save(update_fields=["suspended"])
    resp = native.get(FAVORITES)
    assert all(e["available"] is False and e["target"] is None for e in resp.json()["favorites"])
    assert "zaatar" not in resp.content.decode().lower()

    # Remove both after suspension.
    assert (
        _post(web, action="remove", target_type="product", target_id=str(product.pk)).status_code
        == 200
    )
    assert (
        _post(
            native, action="remove", target_type="restaurant", target_id=str(restaurant.pk)
        ).status_code
        == 200
    )
    assert native.get(FAVORITES).json() == {"favorites": []}


def test_operational_pause_and_sold_out_reflect_real_catalog(devices, catalog):
    _, web, _ = devices
    restaurant, _, product = catalog
    OrderingPause.objects.create(restaurant=restaurant)
    SoldOut.objects.create(item=product)

    assert (
        _post(
            web, action="save", target_type="restaurant", target_id=str(restaurant.pk)
        ).status_code
        == 200
    )
    assert (
        _post(web, action="save", target_type="product", target_id=str(product.pk)).status_code
        == 200
    )
    by_type = {e["target_type"]: e for e in web.get(FAVORITES).json()["favorites"]}
    assert by_type["restaurant"]["target"]["availability"]["paused"] is True
    assert by_type["product"]["target"]["availability"]["paused"] is True
    assert by_type["product"]["target"]["availability"]["in_stock"] is False


def test_coordinates_filter_against_real_delivery_zones(devices, catalog):
    _, web, _ = devices
    in_zone_restaurant, _, in_zone_product = catalog
    _add_delivery_zone(
        in_zone_restaurant,
        south="31.400000",
        north="31.600000",
        west="34.400000",
        east="34.500000",
    )
    out_restaurant = _create_restaurant(slug="far-kitchen", name_en="Far Kitchen")
    _add_delivery_zone(
        out_restaurant,
        south="32.000000",
        north="32.100000",
        west="35.000000",
        east="35.100000",
    )

    assert (
        _post(
            web, action="save", target_type="restaurant", target_id=str(in_zone_restaurant.pk)
        ).status_code
        == 200
    )
    assert (
        _post(
            web, action="save", target_type="product", target_id=str(in_zone_product.pk)
        ).status_code
        == 200
    )
    assert (
        _post(
            web, action="save", target_type="restaurant", target_id=str(out_restaurant.pk)
        ).status_code
        == 200
    )

    assert web.get(FAVORITES, {"latitude": "31.500000"}).status_code == 400
    assert web.get(FAVORITES, {"latitude": "91.0", "longitude": "34.4"}).status_code == 400
    assert web.get(FAVORITES, {"unknown": "1"}).status_code == 400

    resp = web.get(FAVORITES, {"latitude": "31.500000", "longitude": "34.450000"})
    assert resp.status_code == 200
    by_id = {e["target_id"]: e for e in resp.json()["favorites"]}
    assert by_id[str(in_zone_restaurant.pk)]["available"] is True
    assert by_id[str(in_zone_product.pk)]["available"] is True
    assert by_id[str(out_restaurant.pk)]["available"] is False
    assert by_id[str(out_restaurant.pk)]["target"] is None
    assert "far kitchen" not in resp.content.decode().lower()


def test_logout_revokes_only_that_device(devices, catalog):
    _, web, native = devices
    restaurant, _, _ = catalog

    assert (
        _post(
            web, action="save", target_type="restaurant", target_id=str(restaurant.pk)
        ).status_code
        == 200
    )
    assert web.post(LOGOUT, {}, content_type="application/json").status_code == 200
    assert web.get(FAVORITES).status_code == 401
    # Native device remains signed in and sees the saved favorite.
    native_resp = native.get(FAVORITES)
    assert native_resp.status_code == 200
    assert len(native_resp.json()["favorites"]) == 1


def test_invalid_post_payloads_rejected(devices, catalog):
    _, web, _ = devices
    restaurant, _, _ = catalog
    assert (
        web.post(FAVORITES + "?latitude=31.5", {}, content_type="application/json").status_code
        == 400
    )
    assert (
        _post(
            web, action="delete", target_type="restaurant", target_id=str(restaurant.pk)
        ).status_code
        == 400
    )
    assert (
        _post(web, action="save", target_type="menu", target_id=str(restaurant.pk)).status_code
        == 400
    )
    assert (
        _post(web, action="save", target_type="restaurant", target_id="not-a-uuid").status_code
        == 400
    )
    assert (
        _post(
            web, action="save", target_type="restaurant", target_id=str(restaurant.pk), extra="x"
        ).status_code
        == 400
    )
