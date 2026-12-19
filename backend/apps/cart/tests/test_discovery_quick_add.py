import pytest
from django.test import Client

from apps.accounts.tests import test_addresses
from apps.accounts.tests.test_addresses import post
from apps.catalog.models import MenuItem, OrderingPause, ServiceHours, SoldOut
from apps.catalog.tests import conftest as catalog_conftest
from apps.catalog.tests.api.test_choices import extras

devices = test_addresses.devices
cafe = catalog_conftest.cafe
seeded = catalog_conftest.seeded

SEARCH = "/api/v1/discovery/search"
CART = "/api/v1/account/cart"


def _discover_first_dish(client, query="Ramen"):
    response = client.get(SEARCH, {"q": query})
    assert response.status_code == 200
    products = [item for item in response.json()["items"] if item["type"] == "product"]
    assert products
    return products[0]


def _product_detail(client, restaurant_id, item_id):
    response = client.get(f"/api/v1/restaurants/{restaurant_id}/products/{item_id}")
    assert response.status_code == 200
    return response.json()


def _calculate(client, restaurant_id, item_id, quantity=1, selections=None):
    return client.post(
        f"/api/v1/restaurants/{restaurant_id}/products/{item_id}/calculate",
        data={"quantity": quantity, "selections": [] if selections is None else selections},
        content_type="application/json",
    )


def test_simple_dish_quick_add_from_discovery_uses_server_price(devices, seeded):
    web, _ = devices
    dish = _discover_first_dish(web, "Miso")
    assert dish["availability"] == {"open": True, "paused": False, "in_stock": True}

    detail = _product_detail(web, dish["restaurant"]["id"], dish["id"])
    assert detail["groups"] == []
    assert detail["availability"] == {"open": True, "paused": False, "in_stock": True}

    calc = _calculate(web, dish["restaurant"]["id"], dish["id"], quantity=1, selections=[])
    assert calc.status_code == 200
    assert calc.json() == dish["price"]

    added = post(
        web,
        CART,
        revision=0,
        mutation_id="quick-add-simple",
        lines=[
            {
                "restaurant_id": dish["restaurant"]["id"],
                "item_id": dish["id"],
                "quantity": 1,
                "selections": [],
            }
        ],
    )
    assert added.status_code == 200
    body = added.json()
    assert body["revision"] == 1
    assert len(body["lines"]) == 1
    assert body["lines"][0]["item_id"] == dish["id"]
    assert body["lines"][0]["quantity"] == 1
    assert body["lines"][0]["amount"] == calc.json()["amount"]
    assert body["lines"][0]["currency"] == calc.json()["currency"]


def test_required_options_dish_rejects_empty_selection_until_configured(devices, seeded):
    web, _ = devices
    dish = _discover_first_dish(web, "Miso")
    required_group = {**extras(), "min": 1, "max": 1}
    MenuItem.objects.filter(pk=dish["id"]).update(groups=[required_group])

    detail = _product_detail(web, dish["restaurant"]["id"], dish["id"])
    assert any(group["min"] > 0 for group in detail["groups"])

    assert _calculate(web, dish["restaurant"]["id"], dish["id"], selections=[]).status_code == 400
    rejected = post(
        web,
        CART,
        revision=0,
        mutation_id="quick-add-missing-required",
        lines=[
            {
                "restaurant_id": dish["restaurant"]["id"],
                "item_id": dish["id"],
                "quantity": 1,
                "selections": [],
            }
        ],
    )
    assert rejected.status_code == 400
    assert rejected.json() == {"error": "invalid_cart"}
    assert web.get(CART).json() == {"revision": 0, "lines": []}

    choice = required_group["choices"][0]
    picks = [{"group_id": required_group["id"], "choice_id": choice["id"]}]
    calc = _calculate(web, dish["restaurant"]["id"], dish["id"], selections=picks)
    assert calc.status_code == 200

    configured = post(
        web,
        CART,
        revision=0,
        mutation_id="quick-add-configured",
        lines=[
            {
                "restaurant_id": dish["restaurant"]["id"],
                "item_id": dish["id"],
                "quantity": 1,
                "selections": picks,
            }
        ],
    )
    assert configured.status_code == 200
    line = configured.json()["lines"][0]
    assert line["selections"] == picks
    assert line["amount"] == calc.json()["amount"]


def test_conflicting_restaurant_quick_add_preserves_existing_cart(devices, seeded, cafe):
    web, _ = devices
    first = _discover_first_dish(web, "Miso")
    other_item = MenuItem.objects.filter(section__restaurant=cafe).first()

    original = post(
        web,
        CART,
        revision=0,
        mutation_id="quick-add-first",
        lines=[
            {
                "restaurant_id": first["restaurant"]["id"],
                "item_id": first["id"],
                "quantity": 1,
                "selections": [],
            }
        ],
    )
    assert original.status_code == 200
    snapshot = original.json()

    conflict = post(
        web,
        CART,
        revision=snapshot["revision"],
        mutation_id="quick-add-conflict",
        lines=[
            {
                "restaurant_id": first["restaurant"]["id"],
                "item_id": first["id"],
                "quantity": 1,
                "selections": [],
            },
            {
                "restaurant_id": str(cafe.id),
                "item_id": str(other_item.id),
                "quantity": 1,
                "selections": [],
            },
        ],
    )
    assert conflict.status_code == 400
    assert conflict.json() == {"error": "invalid_cart"}
    assert web.get(CART).json() == snapshot


@pytest.mark.parametrize("reason", ["sold_out", "paused", "closed", "hidden"])
def test_availability_change_between_display_and_add_is_rejected(devices, seeded, reason):
    web, _ = devices
    dish = _discover_first_dish(web, "Miso")
    assert dish["availability"] == {"open": True, "paused": False, "in_stock": True}

    if reason == "sold_out":
        SoldOut.objects.create(item_id=dish["id"])
    elif reason == "paused":
        OrderingPause.objects.create(restaurant=seeded)
    elif reason == "closed":
        ServiceHours.objects.create(restaurant=seeded, timezone="UTC", weekly=[None] * 7)
    else:
        MenuItem.objects.filter(pk=dish["id"]).update(is_visible=False)

    rejected = post(
        web,
        CART,
        revision=0,
        mutation_id=f"quick-add-{reason}",
        lines=[
            {
                "restaurant_id": dish["restaurant"]["id"],
                "item_id": dish["id"],
                "quantity": 1,
                "selections": [],
            }
        ],
    )
    assert rejected.status_code == 400
    assert rejected.json() == {"error": "invalid_cart"}
    assert web.get(CART).json() == {"revision": 0, "lines": []}


def test_guest_cannot_mutate_account_cart(seeded):
    dish = _discover_first_dish(Client(), "Miso")
    guest = Client()
    response = post(
        guest,
        CART,
        revision=0,
        mutation_id="guest-attempt",
        lines=[
            {
                "restaurant_id": dish["restaurant"]["id"],
                "item_id": dish["id"],
                "quantity": 1,
                "selections": [],
            }
        ],
    )
    assert response.status_code == 401
