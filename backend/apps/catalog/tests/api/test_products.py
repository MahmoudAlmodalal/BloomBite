from ...models import MenuItem, MenuSection
from .helpers import LIST, check_schema, read


def test_product_matches_published_dish_and_tracks_edits(client, seeded):
    dish = read(client)["sections"][0]["items"][0]
    url = f"{LIST}/{seeded.id}/products/{dish['id']}"
    response = client.get(url)
    assert response.status_code == 200
    assert response["Cache-Control"] == "no-store"
    product = response.json()
    check_schema(product, {"$ref": "#/components/schemas/Product"})
    revision = product.pop("revision")
    assert isinstance(revision, str) and revision
    assert product == {
        **dish,
        "restaurant_id": str(seeded.id),
        "groups": [],
        "availability": {"open": True, "paused": False, "in_stock": True},
    }
    assert client.get(url).json()["revision"] == revision

    MenuItem.objects.filter(pk=dish["id"]).update(price_amount="51.25")
    updated = client.get(url).json()
    assert updated["price"] == {"amount": "51.25", "currency": "ILS"}
    assert updated["revision"] != revision


def test_menu_availability_respects_listing_visibility(client, seeded):
    url = f"{LIST}/{seeded.id}/availability"
    response = client.get(url)
    assert response.status_code == 200
    assert response["Cache-Control"] == "no-store"
    assert response.json() == {"open": True, "paused": False, "sold_out": []}
    check_schema(response.json(), {"$ref": "#/components/schemas/MenuAvailability"})
    seeded.suspended = True
    seeded.save()
    assert client.get(url).status_code == 404


def test_direct_product_links_recheck_all_visibility_levels(client, seeded, cafe):
    section = read(client)["sections"][0]
    dish = section["items"][0]

    def denied(restaurant):
        response = client.get(f"{LIST}/{restaurant.id}/products/{dish['id']}")
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "product_not_found"
        check_schema(response.json(), {"$ref": "#/components/schemas/ErrorEnvelope"})
        assert dish["name"]["en"] not in response.text

    denied(cafe)
    item = MenuItem.objects.filter(pk=dish["id"])
    item.update(is_visible=False)
    denied(seeded)
    item.update(is_visible=True)
    parent = MenuSection.objects.filter(pk=section["id"])
    parent.update(is_visible=False)
    denied(seeded)
    parent.update(is_visible=True)
    seeded.suspended = True
    seeded.save()
    denied(seeded)
    seeded.suspended = False
    seeded.is_visible = False
    seeded.save()
    denied(seeded)
