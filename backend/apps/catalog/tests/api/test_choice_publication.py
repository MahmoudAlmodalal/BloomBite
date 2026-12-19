from uuid import UUID

from django.test import Client

from .helpers import LIST
from .test_choices import extras
from .test_workspace_menu import MENU, PUBLISH, chicken, partner, post, preview


def new_group():
    group = extras()
    group["id"] = None
    for choice in group["choices"]:
        choice["id"] = None
    return group


def test_manager_can_publish_and_reprice_choices_without_replacing_ids(client, seeded):
    grant = partner(client, seeded)
    anonymous = Client()
    draft = preview(client, grant)
    dish = chicken(draft)
    url = f"{LIST}/{seeded.id}/products/{dish['id']}"
    original = anonymous.get(url).json()
    dish["groups"] = [new_group()]
    saved = post(client, MENU, grant_id=grant, **draft)
    assert saved.status_code == 200
    assert anonymous.get(url).json() == original
    saved_group = chicken(saved.json())["groups"][0]
    assert len({UUID(entry["id"]) for entry in [saved_group, *saved_group["choices"]]}) == 4
    assert (
        post(client, PUBLISH, grant_id=grant, revision=saved.json()["revision"]).status_code == 200
    )
    product = anonymous.get(url).json()
    assert product["groups"] == [saved_group]
    assert product["revision"] != original["revision"]

    draft = preview(client, grant)
    chicken(draft)["groups"][0]["choices"][0]["delta"] = "3.50"
    edited = post(client, MENU, grant_id=grant, **draft)
    assert edited.status_code == 200
    assert anonymous.get(url).json() == product
    assert (
        post(client, PUBLISH, grant_id=grant, revision=edited.json()["revision"]).status_code == 200
    )
    updated = anonymous.get(url).json()
    saved_group["choices"][0]["delta"] = "3.50"
    assert updated["groups"] == [saved_group]
    assert updated["revision"] != product["revision"]


def test_invalid_groups_never_replace_a_saved_draft(client, seeded):
    grant = partner(client, seeded)
    original = preview(client, grant)
    egg = new_group()["choices"][0]
    for changes in [
        {"id": extras()["id"]},
        {"min": -1},
        {"min": 2, "max": 1},
        {"min": 3, "max": 3},  # Only two choices are available.
        {"max": 4},
        {"max": False},
        {"choices": []},
        {"choices": [{**egg, "delta": "2.251"}]},
        {"choices": [{**egg, "delta": 2.25}]},
        {"choices": [{**egg, "delta": "1000000.00"}]},
        {"choices": [{**egg, "delta": "-2.25"}]},
        {"choices": [{**egg, "available": 1}]},
        {"choices": [egg] * 41},
    ]:
        draft = preview(client, grant)
        chicken(draft)["groups"] = [{**new_group(), **changes}]
        assert post(client, MENU, grant_id=grant, **draft).status_code == 400, changes

    draft = preview(client, grant)
    chicken(draft)["groups"] = [new_group()] * 21
    assert post(client, MENU, grant_id=grant, **draft).status_code == 400
    assert preview(client, grant) == original


def test_untranslated_choices_and_foreign_choice_ids_stay_private(client, seeded):
    grant = partner(client, seeded)
    draft = preview(client, grant)
    group = new_group()
    group["choices"][0]["name"]["ar"] = ""
    chicken(draft)["groups"] = [group]
    saved = post(client, MENU, grant_id=grant, **draft).json()
    assert post(client, PUBLISH, grant_id=grant, revision=saved["revision"]).status_code == 400
    url = f"{LIST}/{seeded.id}/products/{chicken(draft)['id']}"
    assert Client().get(url).json()["groups"] == []

    other = new_group()
    other["choices"][0] = chicken(saved)["groups"][0]["choices"][0]
    saved["sections"][0]["items"][1]["groups"] = [other]
    assert post(client, MENU, grant_id=grant, **saved).status_code == 400
