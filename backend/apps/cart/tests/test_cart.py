import pytest
from django.test import Client

from apps.accounts.models import User
from apps.accounts.tests import test_addresses
from apps.accounts.tests.test_addresses import post
from apps.catalog.models import MenuItem, OrderingPause, ServiceHours, SoldOut
from apps.catalog.tests import conftest as catalog_conftest
from apps.catalog.tests.api.helpers import read
from apps.catalog.tests.api.test_choices import extras

devices = test_addresses.devices
cafe = catalog_conftest.cafe
seeded = catalog_conftest.seeded

CART = "/api/v1/account/cart"


def test_cart_starts_empty_and_requires_customer_login(devices):
    assert Client().get(CART).status_code == 401
    for device in devices:
        response = device.get(CART)
        assert response.json() == {"revision": 0, "lines": []}
        assert "no-store" in response["Cache-Control"]


def dish(client, restaurant):
    item = read(client)["sections"][0]["items"][0]
    return {"restaurant_id": str(restaurant.id), "item_id": item["id"], "quantity": 1, "selections": []}


def test_web_and_phone_share_normalized_variants_but_other_customers_do_not(devices, seeded):
    web, phone = devices
    plain = dish(web, seeded)
    groups = [extras(), extras()]
    MenuItem.objects.filter(pk=plain["item_id"]).update(groups=groups)
    picks = [{"group_id": g["id"], "choice_id": g["choices"][0]["id"]} for g in groups]
    loaded = dict(plain, selections=picks)
    response = post(
        web,
        CART,
        revision=0,
        mutation_id="from-web",
        lines=[loaded, plain, dict(loaded, selections=picks[::-1], quantity=2)],
    )
    assert response.status_code == 200
    saved = phone.get(CART).json()
    assert saved == response.json()
    assert saved["revision"] == 1
    combined, separate = saved["lines"]
    assert combined["quantity"] == 3
    assert combined["restaurant_slug"] == "samboro-ramen"
    assert combined["amount"] == "160.50"
    assert combined["currency"] == "ILS"
    assert combined["choice_names"] == [{"en": "Egg", "ar": "بيض"}] * 2
    assert separate["amount"] == "49.00"
    credentials = {"email": "other@example.test", "password": "private sample"}
    User.objects.create_user(**credentials, is_verified=True).grants.create(role="customer")
    other = Client()
    assert post(other, "/api/v1/auth/login", **credentials).status_code == 200
    assert other.get(CART).json() == {"revision": 0, "lines": []}


def test_retries_do_not_double_import_or_overwrite_later_edits(devices, seeded):
    web, phone = devices
    line = dish(web, seeded)
    add = {"revision": 0, "mutation_id": "guest-import", "lines": [line]}
    saved = post(web, CART, **add).json()
    assert post(web, CART, **add).json() == saved
    stale = post(phone, CART, revision=0, mutation_id="phone", lines=[])
    assert stale.status_code == 409
    assert stale.json() == {"error": "stale_cart"}
    assert phone.get(CART).json() == saved
    empty = post(phone, CART, revision=1, mutation_id="phone", lines=[]).json()
    assert empty == {"revision": 2, "lines": []}
    assert post(web, CART, **add).json() == empty
    assert post(web, CART, revision=2, mutation_id="guest-import", lines=[line]).status_code == 409
    assert web.get(CART).json() == empty


def test_replacement_fails_atomically_and_can_be_corrected(devices, seeded, cafe):
    web, phone = devices
    line = dish(web, seeded)
    original = post(web, CART, revision=0, mutation_id="meal", lines=[line]).json()
    another = dict(
        line,
        restaurant_id=str(cafe.id),
        item_id=str(MenuItem.objects.filter(section__restaurant=cafe).first().id),
    )

    def replace(lines):
        return post(phone, CART, revision=1, mutation_id="switch", lines=lines)

    for lines in (
        [line, another],
        [dict(line, quantity=True)],
        [dict(line, quantity=0)],
        [line, dict(line, quantity=99)],
        [dict(line, selections=[{}])],
        [dict(line, amount="0.00")],
        [dict(line, owner_id=1)],
        None,
        [None],
    ):
        assert replace(lines).status_code == 400, lines
    assert web.get(CART).json() == original
    assert replace([another]).status_code == 200
    replacement = web.get(CART).json()
    assert replacement["revision"] == 2
    assert [row["restaurant_id"] for row in replacement["lines"]] == [str(cafe.id)]


def test_hidden_stock_hours_and_currency_are_checked_on_each_write(devices, seeded, settings):
    web, phone = devices
    line = dish(web, seeded)
    second = dict(line, item_id=read(web)["sections"][0]["items"][1]["id"])

    def save():
        return post(web, CART, revision=0, mutation_id="meal", lines=[line, second])

    item = MenuItem.objects.filter(pk=line["item_id"])
    item.update(is_visible=False)
    assert save().status_code == 400
    item.update(is_visible=True, currency="USD")
    settings.CATALOG_CURRENCIES = ["ILS", "USD"]
    assert save().status_code == 400
    item.update(currency="ILS")
    settings.CATALOG_CURRENCIES = ["USD"]
    assert save().status_code == 400
    settings.CATALOG_CURRENCIES = ["ILS"]
    for blocked in (
        SoldOut(item_id=line["item_id"]),
        ServiceHours(restaurant=seeded, timezone="UTC", weekly=[None] * 7),
        OrderingPause(restaurant=seeded),
    ):
        blocked.save()
        assert save().status_code == 400
        blocked.delete()
    assert phone.get(CART).json() == {"revision": 0, "lines": []}
    assert save().status_code == 200


@pytest.mark.django_db(transaction=True)
def test_simultaneous_writes_have_one_winner(devices, seeded):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from django.db import connections

    start = Barrier(2)
    line = dish(devices[0], seeded)

    def save(device, quantity):
        try:
            start.wait(timeout=10)
            return post(
                device,
                CART,
                revision=revision,
                mutation_id=f"{revision}-{quantity}",
                lines=[dict(line, quantity=quantity)],
            )
        finally:
            connections.close_all()

    for revision in (0, 1):
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(save, devices, (1, 2)))
        assert sorted(result.status_code for result in results) == [200, 409]
        saved = devices[0].get(CART).json()
        assert saved["revision"] == revision + 1
        assert saved == next(result.json() for result in results if result.status_code == 200)
