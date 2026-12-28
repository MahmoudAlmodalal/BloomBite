from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from django.db import connections
from django.test import Client

from apps.accounts.tests.test_lifecycle import admin_login, post
from apps.catalog.models import MenuSection

from .test_workspace_menu import LIVE, MENU, PUBLISH, chicken, partner, preview

STOCK = "workspace/stock"


def test_kitchen_changes_live_stock_without_republishing(client, seeded):
    grant = partner(client, seeded, "kitchen")
    guest = Client()
    menu = guest.get(LIVE).json()
    dish = chicken(menu)
    restaurant = f"/api/v1/restaurants/{seeded.pk}"
    url = restaurant + "/products/" + dish["id"]
    stock = client.get("/api/v1/" + STOCK, {"grant_id": grant})
    assert stock.status_code == 200
    assert stock.json()["items"][0] == {
        "id": dish["id"],
        "name": dish["name"],
        "in_stock": True,
    }
    for available in (False, True):
        changed = post(client, STOCK, grant_id=grant, item_id=dish["id"], in_stock=available)
        assert changed.status_code == 200
        assert changed.json()["items"][0]["in_stock"] is available
        assert guest.get(restaurant + "/availability").json()["sold_out"] == (
            [] if available else [dish["id"]]
        )
        assert guest.get(url).json()["availability"]["in_stock"] is available
        assert guest.get(LIVE).json() == menu

    operator = Client()
    admin_login(operator)
    sold_out = operator.get("/api/v1/staff/audit", {"action": "sold_out"}).json()["items"]
    restock = operator.get("/api/v1/staff/audit", {"action": "restock"}).json()["items"]
    assert any(row["action"] == "sold_out" and row["outcome"] == "success" for row in sold_out)
    assert any(row["action"] == "restock" and row["outcome"] == "success" for row in restock)


def test_stock_is_scoped_and_survives_a_pending_menu_change(client, seeded, cafe):
    grant = partner(client, seeded, "kitchen")
    manager = Client()
    manager_grant = partner(manager, seeded)
    draft = preview(manager, manager_grant)
    dish = chicken(draft)
    dish["price"]["amount"] = "51.25"
    saved = post(manager, MENU, grant_id=manager_grant, **draft).json()
    foreign = chicken(client.get("/api/v1/restaurants/olive-cafe").json())["id"]
    assert post(client, STOCK, grant_id=grant, item_id=foreign, in_stock=False).status_code == 404
    change = {"item_id": dish["id"], "in_stock": False}
    assert post(client, STOCK, grant_id=manager_grant, **change).status_code == 403
    assert (
        post(client, STOCK, grant_id=grant, restaurant_id=str(cafe.pk), **change).status_code == 400
    )
    assert post(client, STOCK, grant_id=grant, **change).status_code == 200
    assert chicken(client.get(LIVE).json())["price"]["amount"] == "49.00"
    assert preview(manager, manager_grant) == saved
    assert (
        post(manager, PUBLISH, grant_id=manager_grant, revision=saved["revision"]).status_code
        == 200
    )
    assert chicken(client.get(LIVE).json())["price"]["amount"] == "51.25"
    assert client.get(f"/api/v1/restaurants/{seeded.id}/availability").json()["sold_out"] == [
        dish["id"]
    ]


def test_stale_kitchen_screen_cannot_restore_a_newly_hidden_section(client, seeded):
    grant = partner(client, seeded, "kitchen")
    section = client.get(LIVE).json()["sections"][0]
    item = section["items"][0]["id"]
    assert post(client, STOCK, grant_id=grant, item_id=item, in_stock=False).status_code == 200
    MenuSection.objects.filter(pk=section["id"]).update(is_visible=False)
    assert post(client, STOCK, grant_id=grant, item_id=item, in_stock=True).status_code == 404
    restaurant = f"/api/v1/restaurants/{seeded.id}"
    assert client.get(restaurant + "/availability").json()["sold_out"] == []
    assert client.get(restaurant + "/products/" + item).status_code == 404
    assert item not in client.get(LIVE).text


@pytest.mark.django_db(transaction=True)
def test_simultaneous_sold_out_updates_succeed_or_request_retry(client, seeded):
    manager = Client()
    staff = [(client, partner(client, seeded, "kitchen")), (manager, partner(manager, seeded))]
    item = chicken(client.get(LIVE).json())["id"]
    barrier = Barrier(2)

    def hold(session):
        browser, grant = session
        try:
            barrier.wait(timeout=10)
            return post(browser, STOCK, grant_id=grant, item_id=item, in_stock=False).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = sorted(pool.map(hold, staff))
    assert outcomes in ([200, 200], [200, 409])
    assert client.get(f"/api/v1/restaurants/{seeded.pk}/availability").json()["sold_out"] == [item]
