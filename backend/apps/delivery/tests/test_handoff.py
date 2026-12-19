"""Checkout rechecks the selected saved point and current fulfillment mode."""

import pytest

from .test_coverage import COVERAGE, SAVED, TERMS, area, configure, confirmed, post, signed_in

BOOK = "/api/v1/account/addresses"


@pytest.mark.django_db
def test_checkout_rechecks_saved_point_and_mode_without_changing_default():
    restaurant = configure("checkout-cafe")
    merchant = area(restaurant)
    platform = merchant.zone.options.create(
        mode="platform", enabled=True, fee="7.00", minimum_subtotal="25.00", currency="ILS"
    )
    client = signed_in("buyer@example.test")
    restaurant_id = client.get("/api/v1/restaurants/checkout-cafe").json()["id"]
    inside = confirmed(client)
    outside = confirmed(client, latitude="31.700000", address="North office")
    for name, destination in (("Home", inside), ("Work", outside)):
        response = post(client, BOOK, action="create", name=name, destination=destination)
        assert response.status_code == 200
    home, work = client.get(BOOK).json()["addresses"]

    def check(saved):
        return post(
            client,
            SAVED,
            restaurant_id=restaurant_id,
            address_id=saved["id"],
            revision=saved["revision"],
        )

    menu = post(client, COVERAGE, restaurant_id=restaurant_id, destination=inside)
    assert menu.json() == TERMS
    assert check(home).json() == TERMS
    assert check(work).json() == {"eligible": False}
    merchant.zone.selected_mode = "platform"
    merchant.zone.save()
    assert check(home).json() == {
        "eligible": True,
        "mode": "platform",
        "fee": "7.00",
        "minimum_subtotal": "25.00",
        "currency": "ILS",
    }
    platform.enabled = False
    platform.save()
    assert check(home).json() == {"eligible": False}
    assert client.get(BOOK).json() == {"addresses": [home, work]}
    edited = post(
        client,
        BOOK,
        action="update",
        id=work["id"],
        revision=work["revision"],
        name="Work",
        destination=inside,
    )
    assert edited.status_code == 200
    stale = check(work)
    assert stale.status_code == 409
    assert stale.json() == {"error": "address_changed"}
