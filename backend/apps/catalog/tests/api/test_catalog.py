import json
import os
import re
from urllib.request import urlopen

import pytest
from django.db import OperationalError, connection
from openapi_spec_validator import validate

from ...models import MenuItem, MenuSection, Restaurant
from .helpers import DETAIL, DOCS, LIST, SPEC, check_schema, read


def test_openapi_and_documented_examples():
    validate(SPEC)
    examples = re.findall(r"```json\n(.*?)\n```", (DOCS / "API.md").read_text(), re.DOTALL)
    names = ["RestaurantList", "RestaurantDetail", "ErrorEnvelope", "DiscoveryResponse"]
    for example, name in zip(examples, names, strict=True):
        check_schema(json.loads(example), {"$ref": f"#/components/schemas/{name}"})


@pytest.mark.django_db
def test_empty_catalog_and_readiness(client):
    readiness = client.get("/health/ready")
    assert readiness.status_code == 200
    assert readiness.json() == {"ready": True}
    assert read(client, LIST) == {"items": []}
    assert read(client, DETAIL, 404)["error"]["code"] == "restaurant_not_found"


def test_list_and_bilingual_menu(client, seeded):
    (card,) = read(client, LIST)["items"]
    assert card["id"] == str(seeded.id)
    for language in ("ar", "en"):
        assert read(client, LIST, HTTP_ACCEPT_LANGUAGE=language)["items"] == [card]
    menu = read(client, HTTP_ACCEPT_LANGUAGE="ar")
    assert menu == read(client, HTTP_ACCEPT_LANGUAGE="en")
    assert {k: v for k, v in menu.items() if k != "sections"} == card
    assert card["slug"] == "samboro-ramen"
    assert card["name"] == {"ar": "سامبورو رامن", "en": "Samboro Ramen"}
    assert card["description"] == {"ar": "رامن وأطباق يابانية", "en": "Ramen and Japanese dishes"}
    assert card["cover_url"] is None
    assert [s["name"]["en"] for s in menu["sections"]] == ["Ramen", "Sides"]
    dishes = [item for section in menu["sections"] for item in section["items"]]
    assert [d["name"]["en"] for d in dishes] == [
        "Chicken Ramen",
        "Spicy Miso Ramen",
        "Chicken Gyoza",
        "Crispy Chicken Wings",
    ]
    assert [d["price"] for d in dishes] == [
        {"amount": amount, "currency": "ILS"} for amount in ("49.00", "35.00", "40.00", "18.00")
    ]
    assert all(d["image_url"] is None for d in dishes)


@pytest.mark.django_db(transaction=True)
def test_committed_edits_and_visibility(client, seeded, live_server, create_cafe):
    def checkpoint(message):
        if os.getenv("CATALOG_WALKTHROUGH") == "1":
            input(f"{live_server.url} — {message}. Press Enter to continue.\n")

    with urlopen(live_server.url + LIST, timeout=5) as response:
        assert [r["slug"] for r in json.load(response)["items"]] == ["samboro-ramen"]
    checkpoint("Only Samboro visible")
    create_cafe(currency="ILS")
    listing = read(client, LIST)
    assert [r["slug"] for r in listing["items"]] == ["samboro-ramen", "olive-cafe"]
    cafe_menu = read(client, f"{LIST}/olive-cafe")
    assert cafe_menu["id"] == listing["items"][1]["id"]
    assert cafe_menu["sections"][0]["items"][0]["name"]["en"] == "Mint Tea"
    original = read(client)
    assert original["id"] == listing["items"][0]["id"]
    before = original["sections"][0]["items"][0]
    assert before["name"]["en"] == "Chicken Ramen"
    assert before["price"] == {"amount": "49.00", "currency": "ILS"}
    checkpoint("Both restaurants visible, Chicken Ramen at 49.00 ILS")
    dish = MenuItem.objects.filter(pk=before["id"])
    dish.update(price_amount="51.25", name_en="New Chicken Ramen")
    edited_menu = read(client)
    after = edited_menu["sections"][0]["items"][0]
    assert after["price"] == {"amount": "51.25", "currency": "ILS"}
    assert after["name"] == {"ar": before["name"]["ar"], "en": "New Chicken Ramen"}
    assert after["id"] == before["id"]
    checkpoint("New Chicken Ramen at 51.25 ILS")

    dish.update(is_visible=False)
    assert [d["name"]["en"] for d in read(client)["sections"][0]["items"]] == ["Spicy Miso Ramen"]
    checkpoint("Chicken Ramen hidden")

    restaurant = Restaurant.objects.filter(pk=seeded.pk)
    restaurant.update(is_visible=False)
    assert read(client, LIST)["items"] == listing["items"][1:]
    assert read(client, DETAIL, 404)["error"]["code"] == "restaurant_not_found"
    assert read(client, f"{LIST}/olive-cafe") == cafe_menu
    checkpoint("Samboro hidden, Olive Cafe still visible")
    restaurant.update(is_visible=True)
    dish.update(is_visible=True)
    assert read(client) == edited_menu
    dish.update(price_amount="49.00", name_en="Chicken Ramen")
    assert read(client, LIST) == listing
    assert read(client) == original
    checkpoint("Samboro restored at 49.00 ILS")


def test_restoring_parents_preserves_hidden_dishes(client, seeded):
    MenuItem.objects.filter(name_en="Chicken Ramen").update(is_visible=False)
    seeded.sections.update(is_visible=False)
    assert read(client)["sections"] == []
    seeded.sections.update(is_visible=True)
    assert len(read(client)["sections"][0]["items"]) == 1
    MenuItem.objects.update(is_visible=False)
    assert [s["items"] for s in read(client)["sections"]] == [[], []]
    Restaurant.objects.update(is_visible=False)
    Restaurant.objects.update(is_visible=True)
    assert [s["items"] for s in read(client)["sections"]] == [[], []]


def test_multiple_restaurants_ties_and_empty_menu(client, seeded):
    second = Restaurant.objects.create(
        slug="second",
        name_en="Second",
        name_ar="ثاني",
        description_en="Test",
        description_ar="تجربة",
        is_visible=False,
    )
    assert [r["id"] for r in read(client, LIST)["items"]] == [str(seeded.id)]
    second.is_visible = True
    second.save(update_fields=["is_visible"])
    assert [r["id"] for r in read(client, LIST)["items"]] == sorted(
        [str(second.id), str(seeded.id)]
    )
    menu = read(client, f"{LIST}/second")
    assert menu["id"] == str(second.id)
    assert menu["sections"] == []

    MenuSection.objects.update(sort_order=0)
    MenuItem.objects.update(sort_order=0)
    sections = read(client)["sections"]
    for group in [sections, *(s["items"] for s in sections)]:
        ids = [entry["id"] for entry in group]
        assert len(ids) == 2
        assert ids == sorted(ids)


@pytest.mark.django_db
def test_unready_database(client):
    def fail(*args):
        raise OperationalError("unavailable")

    with connection.execute_wrapper(fail):
        response = client.get("/health/ready")
    assert response.status_code == 503
    assert response.json() == {"ready": False}
