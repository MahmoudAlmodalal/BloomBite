from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from django.db import connections
from django.test import Client

from apps.accounts.tests.test_lifecycle import employee, login, post

MENU = "workspace/menu"
PUBLISH = MENU + "/publish"
LIVE = "/api/v1/restaurants/samboro-ramen"


def partner(browser, restaurant, role="manager"):
    user = employee(
        f"{role}-{restaurant.slug}@example.test",
        "restaurant",
        restaurant=restaurant,
        member_role=role,
    )
    grant = login(browser, user.email)["grants"][0]["id"]
    assert post(browser, "workspace/select", grant_id=grant).status_code == 200
    return grant


def preview(browser, grant):
    response = browser.get("/api/v1/" + MENU, {"grant_id": grant})
    assert response.status_code == 200
    return response.json()


def chicken(menu):
    return menu["sections"][0]["items"][0]


def test_private_edit_and_publication_preserve_other_translation_and_uuid(client, seeded):
    grant = partner(client, seeded)
    anonymous = Client()
    before = anonymous.get(LIVE).json()
    draft = preview(client, grant)
    assert chicken(draft)["price"] == {"amount": "49.00", "currency": "ILS"}
    chicken(draft)["price"]["amount"] = "51.25"
    chicken(draft)["name"]["en"] = "New Chicken Ramen"
    saved = post(client, MENU, grant_id=grant, **draft)
    assert saved.status_code == 200
    assert preview(client, grant) == saved.json()
    assert chicken(saved.json()) == chicken(draft)
    assert anonymous.get(LIVE).json() == before
    published = post(client, PUBLISH, grant_id=grant, revision=saved.json()["revision"])
    assert published.status_code == 200
    assert chicken(anonymous.get(LIVE).json()) == {
        **chicken(before),
        "price": {"amount": "51.25", "currency": "ILS"},
        "name": {"en": "New Chicken Ramen", "ar": "رامن الدجاج"},
    }


def test_incomplete_translation_is_private_even_after_attempted_publish(client, seeded):
    grant = partner(client, seeded, "owner")
    before = client.get(LIVE).json()
    draft = preview(client, grant)
    chicken(draft)["price"]["amount"] = "51.25"
    draft["sections"][-1]["items"][-1]["description"]["ar"] = " "
    response = post(client, MENU, grant_id=grant, **draft)
    assert response.status_code == 200
    revision = response.json()["revision"]
    assert post(client, PUBLISH, grant_id=grant, revision=revision).status_code == 400
    assert preview(client, grant) == response.json()
    assert client.get(LIVE).json() == before


def test_private_edit_rejects_invalid_money_structure_and_foreign_ids(client, seeded, cafe):
    grant = partner(client, seeded)
    original = preview(client, grant)
    foreign = chicken(client.get("/api/v1/restaurants/olive-cafe").json())["id"]
    for fields in [
        {"price": {"amount": "49.001", "currency": "ILS"}},
        {"price": {"amount": "49.00", "currency": "ZZZ"}},
        {"price": {"amount": 49.00, "currency": "ILS"}},
        {"price": {"amount": "-1.00", "currency": "ILS"}},
        {"id": foreign},
        {"image_url": "https://unknown.example.com/abc"},
        {"description": {"ar": "س", "en": "\x00"}},
        {"name": []},
        {"extra": "value"},
    ]:
        draft = preview(client, grant)
        chicken(draft).update(fields)
        assert post(client, MENU, grant_id=grant, **draft).status_code == 400
    assert preview(client, grant) == original


@pytest.mark.django_db(transaction=True)
def test_concurrent_first_edits_have_one_winner(client, seeded):
    manager = Client()
    owner_id = partner(client, seeded, "owner")
    manager_id = partner(manager, seeded)
    start = Barrier(2)

    def edit(args):
        browser, grant, name = args
        try:
            draft = preview(browser, grant)
            chicken(draft)["name"]["en"] = name
            start.wait(timeout=10)
            return post(browser, MENU, grant_id=grant, **draft).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(
            pool.map(edit, [(client, owner_id, "Owner"), (manager, manager_id, "Manager")])
        )
    assert sorted(outcomes) == [200, 409]
    current = preview(client, owner_id)
    assert chicken(current)["name"]["en"] == ("Owner" if outcomes[0] == 200 else "Manager")
    for path, fields in [(PUBLISH, {}), (MENU, {"sections": current["sections"]})]:
        assert post(client, path, grant_id=owner_id, revision=1, **fields).status_code == 409
    assert chicken(client.get(LIVE).json())["name"]["en"] == "Chicken Ramen"


def test_only_scoped_editors_can_preview_save_or_publish_approved_menus(client, seeded, cafe):
    grant = partner(client, seeded)
    draft = preview(client, grant)
    for role, restaurant in [("kitchen", seeded), ("owner", cafe)]:
        other = Client()
        other_grant = partner(other, restaurant, role)
        expected = grant if role == "owner" else other_grant
        assert other.get("/api/v1/" + MENU, {"grant_id": expected}).status_code == 403
        assert post(other, MENU, grant_id=expected, **draft).status_code == 403
        assert post(other, PUBLISH, grant_id=expected, revision=1).status_code == 403
    assert post(other, MENU, grant_id=other_grant, **draft).status_code == 400
    assert (
        post(
            other, PUBLISH, grant_id=other_grant, revision=1, restaurant_id=str(seeded.pk)
        ).status_code
        == 400
    )
    assert post(client, MENU, grant_id=grant, **draft).status_code == 200
    seeded.application.state = "draft"
    seeded.application.save()
    assert post(client, PUBLISH, grant_id=grant, revision=2).status_code == 403
    seeded.application.state = "approved"
    seeded.application.save()
    seeded.suspended = True
    seeded.save()
    assert post(client, PUBLISH, grant_id=grant, revision=2).status_code == 403


def dish(ar, en):
    return {
        "id": None,
        "name": {"ar": ar, "en": en},
        "description": {"ar": "طازج", "en": "Fresh"},
        "price": {"amount": "3.25", "currency": "ILS"},
        "image_url": None,
        "visible": True,
        "groups": [],
    }


def test_create_save_reorder_and_publish_sections_and_dishes(client, seeded):
    grant = partner(client, seeded, "owner")
    before = client.get(LIVE).json()
    draft = preview(client, grant)
    draft["sections"].extend(
        [
            {
                "id": None,
                "name": {"ar": "مشروبات", "en": "Drinks"},
                "visible": True,
                "archived": False,
                "items": [dish("شاي", "Tea"), dish("قهوة", "Coffee")],
            },
            {
                "id": None,
                "name": {"ar": "حلويات", "en": "Desserts"},
                "visible": True,
                "archived": False,
                "items": [dish("كنافة", "Knafeh")],
            },
        ]
    )
    created = post(client, MENU, grant_id=grant, **draft)
    assert created.status_code == 200
    draft = created.json()
    draft["sections"].reverse()
    for section in draft["sections"]:
        section["items"].reverse()
    saved = post(client, MENU, grant_id=grant, **draft)
    assert saved.status_code == 200
    assert preview(client, grant)["sections"] == draft["sections"]
    assert client.get(LIVE).json() == before
    assert (
        post(client, PUBLISH, grant_id=grant, revision=saved.json()["revision"]).status_code == 200
    )
    sections = client.get(LIVE).json()["sections"]
    assert [s["name"]["en"] for s in sections] == ["Desserts", "Drinks", "Sides", "Ramen"]
    assert [s["id"] for s in sections] == [s["id"] for s in draft["sections"]]
    assert [d["name"]["ar"] for d in sections[1]["items"]] == ["قهوة", "شاي"]
    assert sections[1]["items"][0]["price"] == {"amount": "3.25", "currency": "ILS"}
    assert sections[-1]["items"] == list(reversed(before["sections"][0]["items"]))
    assert sections[-1]["id"] == before["sections"][0]["id"]


@pytest.mark.parametrize("hidden", ["visible", "archived"])
def test_hide_or_archive_preserves_individual_visibility_and_links(client, seeded, cafe, hidden):
    owner = partner(client, seeded, "owner")
    original = client.get(LIVE).json()
    ramen, sides = original["sections"]
    chicken_item, miso = ramen["items"]
    products = f"/api/v1/restaurants/{seeded.pk}/products/"
    draft = preview(client, owner)
    section = draft["sections"][0]
    section[hidden] = not section[hidden]
    chicken(draft)["visible"] = False
    other = Client()
    foreign = partner(other, cafe)
    assert post(other, MENU, grant_id=foreign, **draft).status_code == 400
    saved = post(client, MENU, grant_id=owner, **draft)
    assert saved.status_code == 200
    assert client.get(LIVE).json() == original
    assert client.get(products + chicken_item["id"]).status_code == 200
    assert (
        post(client, PUBLISH, grant_id=owner, revision=saved.json()["revision"]).status_code == 200
    )
    assert client.get(LIVE).json()["sections"] == [sides]
    for item in ramen["items"]:
        assert client.get(products + item["id"]).status_code == 404

    draft = preview(client, owner)
    assert draft["sections"][0] == section
    draft["sections"][0][hidden] = not section[hidden]
    saved = post(client, MENU, grant_id=owner, **draft)
    assert (
        post(client, PUBLISH, grant_id=owner, revision=saved.json()["revision"]).status_code == 200
    )
    assert client.get(LIVE).json()["sections"] == [{**ramen, "items": [miso]}, sides]
    assert client.get(products + chicken_item["id"]).status_code == 404
    assert client.get(products + miso["id"]).status_code == 200

    draft = preview(client, owner)
    chicken(draft)["visible"] = True
    saved = post(client, MENU, grant_id=owner, **draft)
    assert (
        post(client, PUBLISH, grant_id=owner, revision=saved.json()["revision"]).status_code == 200
    )
    assert client.get(LIVE).json() == original
