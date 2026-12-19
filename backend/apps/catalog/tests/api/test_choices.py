from uuid import uuid4

from ...models import MenuItem
from .helpers import LIST, check_schema, read


def choice(en, ar, delta, *, available=True):
    return {
        "id": str(uuid4()),
        "name": {"en": en, "ar": ar},
        "delta": delta,
        "available": available,
    }


def test_calculation_errors_identify_the_corresponding_request(client, seeded, caplog):
    item_id = read(client)["sections"][0]["items"][0]["id"]
    url = f"{LIST}/{seeded.pk}/products/{item_id}/calculate"
    for mime, status, code in [
        ("application/json", 400, "invalid_selection"),
        ("text/plain", 415, "unsupported_media_type"),
    ]:
        response = client.post(url, data="{", content_type=mime)
        assert response.status_code == status
        payload = response.json()
        check_schema(payload, {"$ref": "#/components/schemas/ErrorEnvelope"})
        assert payload["error"]["code"] == code
        assert payload["error"]["request_id"] in caplog.text


def extras():
    return {
        "id": str(uuid4()),
        "name": {"en": "Extras", "ar": "إضافات"},
        "min": 0,
        "max": 1,
        "choices": [
            choice("Egg", "بيض", "2.25"),
            choice("Onion", "بصل", "0.00"),
            choice("Chicken", "دجاج", "4.50", available=False),
        ],
    }


def test_published_options_change_product_revision_without_changing_menu(client, seeded):
    menu = read(client)
    dish_id = menu["sections"][0]["items"][0]["id"]
    url = f"{LIST}/{seeded.id}/products/{dish_id}"
    original = client.get(url).json()
    group = extras()
    MenuItem.objects.filter(pk=dish_id).update(groups=[group])
    updated = client.get(url).json()
    check_schema(updated, {"$ref": "#/components/schemas/Product"})
    assert updated["groups"] == [group]
    assert original["revision"] != updated["revision"]
    assert read(client) == menu


def test_calculate_uses_only_the_current_published_prices(client, seeded):
    dish_id = read(client)["sections"][0]["items"][0]["id"]
    url = f"{LIST}/{seeded.id}/products/{dish_id}/calculate"
    group = extras()
    MenuItem.objects.filter(pk=dish_id).update(groups=[group])
    egg = {"group_id": group["id"], "choice_id": group["choices"][0]["id"]}

    def total(quantity, selections):
        data = {"quantity": quantity, "selections": selections}
        check_schema(data, {"$ref": "#/components/schemas/CalculationRequest"})
        response = client.post(url, data, content_type="application/json")
        assert response.status_code == 200
        assert response["Cache-Control"] == "no-store"
        check_schema(response.json(), {"$ref": "#/components/schemas/CalculationTotal"})
        return response.json()

    assert total(1, [egg]) == {"amount": "51.25", "currency": "ILS"}
    assert total(2, [egg]) == {"amount": "102.50", "currency": "ILS"}
    assert total(1, []) == {"amount": "49.00", "currency": "ILS"}


def test_calculate_requires_valid_selections_for_this_dish_and_group(client, seeded):
    first, second = read(client)["sections"][0]["items"]
    url = f"{LIST}/{seeded.id}/products/{first['id']}/calculate"
    group = {**extras(), "min": 1}
    optional = extras()
    foreign = extras()
    MenuItem.objects.filter(pk=first["id"]).update(groups=[group, optional])
    MenuItem.objects.filter(pk=second["id"]).update(groups=[foreign])

    def pick(group, index=0):
        return {"group_id": group["id"], "choice_id": group["choices"][index]["id"]}

    egg = pick(group)
    for selections in [
        [],
        [egg, pick(group, 1)],
        [egg, egg],
        [pick(group, 2)],
        [egg, pick(foreign)],
        [egg, {**pick(optional), "choice_id": egg["choice_id"]}],
        [egg, {"choice_id": []}],
        [egg, {**pick(optional), "delta": "0.01"}],
    ]:
        response = client.post(
            url, {"quantity": 1, "selections": selections}, content_type="application/json"
        )
        assert response.status_code == 400, selections
        assert response.json()["error"]["code"] == "invalid_selection"

    for quantity in [0, 100, False, 1.5, "2"]:
        response = client.post(
            url, {"quantity": quantity, "selections": [egg]}, content_type="application/json"
        )
        assert response.status_code == 400

    response = client.post(
        url, {"quantity": 1, "selections": [egg, pick(optional)]}, content_type="application/json"
    )
    assert response.json() == {"amount": "53.50", "currency": "ILS"}

    MenuItem.objects.filter(pk=first["id"]).update(is_visible=False)
    response = client.post(
        url, {"quantity": 1, "selections": [egg]}, content_type="application/json"
    )
    assert response.status_code == 404
