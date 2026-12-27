import pytest

from apps.accounts.tests.test_lifecycle import post
from apps.accounts.tests.test_team import member, restaurant
from apps.delivery.models import DeliveryZone

pytestmark = pytest.mark.django_db
WORKSPACE = "workspace/delivery"
URL = "/api/v1/" + WORKSPACE


def area(place, name="Market", priority=1, enabled=True):
    zone = DeliveryZone.objects.create(
        restaurant=place,
        name=name,
        south=31,
        north=32,
        west=34,
        east=35,
        enabled=enabled,
        priority=priority,
    )
    for mode in ("platform", "merchant"):
        zone.options.create(
            mode=mode,
            enabled=mode == "merchant",
            fee="8.50",
            minimum_subtotal="35.00",
            currency="ILS",
        )
    return zone


@pytest.mark.parametrize("role", ["manager", "owner"])
def test_only_available_options_in_the_selected_restaurant(role):
    place = restaurant("first")
    _, (client, grant) = member("authorized@example.com", place, role)
    zone = area(place)
    area(place, "Valley", 2, enabled=False)
    area(restaurant("second"), "Harbor")
    response = client.get(URL, {"grant_id": grant})
    assert response.status_code == 200
    assert response.json() == {
        "zones": [
            {
                "id": zone.pk,
                "name": "Market",
                "revision": 1,
                "selected_mode": "",
                "options": [
                    {
                        "mode": "merchant",
                        "fee": "8.50",
                        "minimum_subtotal": "35.00",
                        "currency": "ILS",
                    }
                ],
            }
        ]
    }


@pytest.mark.parametrize("role", ["manager", "owner"])
def test_save_an_approved_selection_and_stop_serving_the_area(role):
    place = restaurant("first")
    _, (client, grant) = member("authorized@example.com", place, role)
    zone = area(place)
    data = {"grant_id": grant, "zone_id": zone.pk, "revision": 1, "mode": "merchant"}
    result = post(client, WORKSPACE, **data)
    assert result.status_code == 200
    saved = client.get(URL, {"grant_id": grant}).json()
    assert saved == result.json()
    assert saved["zones"][0]["selected_mode"] == "merchant"
    assert saved["zones"][0]["revision"] == 2
    stopped = post(client, WORKSPACE, **(data | {"mode": "", "revision": 2}))
    assert stopped.json()["zones"][0]["selected_mode"] == ""


@pytest.mark.parametrize("role", ["manager", "owner"])
def test_only_current_authorized_members_can_choose_approved_modes_for_their_restaurant(role):
    place = restaurant("first")
    user, (client, grant) = member("authorized@example.com", place, role)
    _, (staff, kitchen) = member("staff@example.com", place, "kitchen")
    zone = area(place)
    other = area(restaurant("second"))
    data = {"grant_id": grant, "zone_id": zone.pk, "revision": 1, "mode": "merchant"}
    assert staff.get(URL, {"grant_id": kitchen}).status_code == 403
    assert post(staff, WORKSPACE, **(data | {"grant_id": kitchen})).status_code == 403
    assert post(client, WORKSPACE, **(data | {"zone_id": other.pk})).status_code == 404
    for extra in ({"fee": 0}, {"south": 0}, {"zone_id": True}, {"revision": True}, {"mode": []}):
        assert post(client, WORKSPACE, **(data | extra)).status_code == 400
    denied = post(client, WORKSPACE, **(data | {"mode": "platform"}))
    assert denied.json() == {"error": "delivery_unavailable"}
    assert client.get(URL, {"grant_id": grant}).json()["zones"][0]["selected_mode"] == ""
    user.grants.filter(pk=grant).update(active=False)
    assert post(client, WORKSPACE, **data).status_code == 401


@pytest.mark.parametrize("role", ["manager", "owner"])
def test_stale_member_cannot_override_operator_changes_or_switch_to_a_fallback(role):
    place = restaurant("first")
    _, (client, grant) = member("authorized@example.com", place, role)
    zone = area(place)
    data = {"grant_id": grant, "zone_id": zone.pk, "revision": 1, "mode": "merchant"}
    assert post(client, WORKSPACE, **data).status_code == 200
    stale = post(client, WORKSPACE, **(data | {"mode": ""}))
    assert stale.status_code == 409
    assert stale.json() == {"error": "delivery_changed"}
    zone.options.filter(mode="merchant").update(enabled=False)
    zone.options.filter(mode="platform").update(enabled=True)
    disabled = post(client, WORKSPACE, **(data | {"revision": 2}))
    assert disabled.status_code == 409
    assert disabled.json() == {"error": "delivery_unavailable"}
    visible = client.get(URL, {"grant_id": grant}).json()["zones"][0]
    assert visible["selected_mode"] == ""
    assert [opt["mode"] for opt in visible["options"]] == ["platform"]
