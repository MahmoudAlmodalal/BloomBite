import pytest
from django.db import OperationalError, connection
from django.test import Client

from apps.accounts.models import User
from apps.catalog.models import Restaurant
from apps.delivery.models import DeliveryZone

COVERAGE = "/api/v1/delivery/coverage"
SAVED = "/api/v1/account/coverage"
POINT = {
    "address": "17 Apricot Street",
    "instructions": "Ring at the green gate",
    "latitude": "31.512345",
    "longitude": "34.423456",
}
TERMS = {
    "eligible": True,
    "mode": "merchant",
    "fee": "4.50",
    "minimum_subtotal": "30.00",
    "currency": "ILS",
}


def post(client, path, **data):
    return client.post(path, data, content_type="application/json")


def confirmed(client, **changes):
    return post(client, "/api/v1/delivery/confirm", **{**POINT, **changes}).json()["destination"]


def configure(slug):
    return Restaurant.objects.create(
        slug=slug,
        name_en="Cafe",
        name_ar="مقهى",
        description_en="Coffee",
        description_ar="قهوة",
        is_visible=True,
    )


def area(restaurant, *, priority=1, fee="4.50", **changes):
    bounds = {"south": "31.512345", "west": "34.423456", "north": "31.6", "east": "34.5"}
    zone = DeliveryZone.objects.create(
        restaurant=restaurant,
        name="Centre",
        enabled=True,
        selected_mode="merchant",
        priority=priority,
        **{**bounds, **changes},
    )
    return zone.options.create(
        mode="merchant", enabled=True, fee=fee, minimum_subtotal="30.00", currency="ILS"
    )


@pytest.fixture
def option(db):
    return area(configure("cafe"))


def test_corner_qualifies_without_exposing_address_or_issuing_a_quote(client, option, caplog):
    response = post(
        client,
        COVERAGE,
        restaurant_id=str(option.zone.restaurant_id),
        destination=confirmed(client),
    )
    assert response.status_code == 200
    assert response.json() == TERMS
    assert "no-store" in response["Cache-Control"]
    for path in ("/api/v1/restaurants", "/api/v1/restaurants/cafe"):
        public = client.get(path)
        assert public.status_code == 200
        for value in POINT.values():
            assert value not in public.content.decode()
            assert value not in caplog.text


@pytest.mark.parametrize("change", [{"is_visible": False}, {"suspended": True}])
def test_new_request_rechecks_publication(client, option, change):
    restaurant = option.zone.restaurant
    request = {"restaurant_id": str(restaurant.pk), "destination": confirmed(client)}
    assert post(client, COVERAGE, **request).json() == TERMS
    Restaurant.objects.filter(pk=restaurant.pk).update(**change)
    assert post(client, COVERAGE, **request).json() == {"eligible": False}


def test_reject_unconfirmed_or_edited_points_and_malformed_restaurant(client, option):
    restaurant_id = str(option.zone.restaurant_id)
    destination = confirmed(client)
    for invalid in (
        POINT,
        None,
        {**destination, "latitude": "31.512346"},
        {**destination, "instructions": "Use the back entrance"},
        {**destination, "confirmation": "forged"},
    ):
        response = post(client, COVERAGE, restaurant_id=restaurant_id, destination=invalid)
        assert response.status_code == 400
        assert response.json() == {"error": "unconfirmed_destination"}
    for invalid_id in (None, [], "cafe"):
        response = post(client, COVERAGE, restaurant_id=invalid_id, destination=destination)
        assert response.status_code == 400
        assert response.json() == {"error": "invalid_restaurant"}


def signed_in(email):
    credentials = {"email": email, "password": "sample customer passphrase"}
    user = User.objects.create_user(**credentials, is_verified=True)
    user.grants.create(role="customer")
    client = Client()
    assert post(client, "/api/v1/auth/login", **credentials).status_code == 200
    return client


def test_only_owner_can_use_a_saved_point(client, option):
    owner = signed_in("owner@example.test")
    destination = confirmed(owner)
    response = post(
        owner, "/api/v1/account/addresses", action="create", name="Home", destination=destination
    )
    home = response.json()["addresses"][0]
    ref = {
        "restaurant_id": str(option.zone.restaurant_id),
        "address_id": home["id"],
        "revision": home["revision"],
    }
    assert post(owner, SAVED, **ref).json() == TERMS
    assert post(client, SAVED, **ref).status_code == 401
    other = signed_in("other@example.test")
    denied = post(other, SAVED, **ref)
    assert denied.status_code == 404
    assert denied.json() == {"error": "address_not_found"}
    assert post(owner, SAVED, **ref, destination=destination).status_code == 400


def test_outage_is_retryable_without_exposing_the_point(client, option, caplog):
    def offline(*_):
        raise OperationalError("failure near 31.512345")

    data = {"restaurant_id": str(option.zone.restaurant_id), "destination": confirmed(client)}
    with connection.execute_wrapper(offline):
        unavailable = post(client, COVERAGE, **data)
        account = post(signed_out_with_expired_cookie(), SAVED, restaurant_id=data["restaurant_id"])
    for response in (unavailable, account):
        assert response.status_code == 503
        assert response.json() == {"error": "coverage_unavailable"}
        assert "no-store" in response["Cache-Control"]
    assert POINT["latitude"] not in caplog.text
    assert post(client, COVERAGE, **data).json() == TERMS


def signed_out_with_expired_cookie():
    client = Client()
    client.cookies["bb_session"] = "old-cookie"
    return client


def test_existing_confirmation_cannot_reuse_withdrawn_road_access(
    client, option, tmp_path, settings
):
    data = {"restaurant_id": str(option.zone.restaurant_id), "destination": confirmed(client)}
    assert post(client, COVERAGE, **data).json() == TERMS
    settings.DELIVERY_ACCESS_FILE = tmp_path / "access.json"
    assert post(client, COVERAGE, **data).status_code == 503
    settings.DELIVERY_ACCESS_FILE.write_text('[["32.00", "34.00"]]')
    assert post(client, COVERAGE, **data).json() == {"error": "unroutable_point"}


def test_priority_is_local_to_each_restaurant_and_all_edges_count(client, option):
    first = option.zone.restaurant
    second = configure("bistro")
    area(first, priority=20, fee="2.25", north="31.55", east="34.45")
    area(second, priority=40, fee="9.99")
    point = confirmed(client, latitude="31.55", longitude="34.45")
    for restaurant, fee in ((first, "2.25"), (second, "9.99")):
        result = post(client, COVERAGE, restaurant_id=str(restaurant.pk), destination=point)
        assert result.json() == {**TERMS, "fee": fee}
    # A step outside the inner rectangle still falls within the wider area.
    outer = confirmed(client, latitude="31.550001", longitude="34.45")
    result = post(client, COVERAGE, restaurant_id=str(first.pk), destination=outer)
    assert result.json() == TERMS
    outside = confirmed(client, longitude="34.500001")
    result = post(client, COVERAGE, restaurant_id=str(first.pk), destination=outside)
    assert result.json() == {"eligible": False}


@pytest.mark.parametrize("action", ["disable_zone", "disable_mode", "deselect", "unapprove"])
def test_recheck_operating_configuration(client, option, settings, action):
    data = {"restaurant_id": str(option.zone.restaurant_id), "destination": confirmed(client)}
    assert post(client, COVERAGE, **data).json() == TERMS
    if action == "disable_zone":
        option.zone.enabled = False
        option.zone.save()
    elif action == "disable_mode":
        option.enabled = False
        option.save()
    elif action == "deselect":
        option.zone.selected_mode = ""
        option.zone.save()
    else:
        settings.CATALOG_CURRENCIES = []
    assert post(client, COVERAGE, **data).json() == {"eligible": False}
