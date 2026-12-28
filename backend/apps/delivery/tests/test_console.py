import pytest

from apps.accounts.tests.test_console import CONSOLE
from apps.accounts.tests.test_lifecycle import admin_login, employee, login
from apps.catalog.models import Restaurant

from ..models import DeliveryZone

pytestmark = pytest.mark.django_db
DELIVERY = CONSOLE + "/delivery"


@pytest.fixture
def zone(client):
    user = admin_login(client)
    user.language = "en"
    user.save()
    grant_id = client.get("/api/v1/auth/session").json()["grant_id"]
    restaurant = Restaurant.objects.create(slug="pie", is_visible=False)
    return {
        "restaurant_id": str(restaurant.pk),
        "grant_id": grant_id,
        "name": "City centre",
        "south": "31.9",
        "north": "32.1",
        "west": "35.1",
        "east": "35.3",
        "priority": "10",
        "enabled": "on",
        "merchant-enabled": "on",
        "merchant-fee": "12.50",
        "merchant-minimum_subtotal": "50.00",
        "merchant-currency": "ILS",
    }


def test_legacy_delivery_redirects_and_post_returns_410(client, zone):
    query = {"restaurant_id": zone["restaurant_id"]}
    detail = client.get(CONSOLE, query)
    assert detail.status_code == 302
    assert detail["Location"] == f"/admin/restaurants/{zone['restaurant_id']}"
    retired = client.post(DELIVERY, zone)
    assert retired.status_code == 410
    assert retired.json() == {"error": "legacy_html_retired"}
    assert "no-store" in retired.headers["Cache-Control"]
    assert not DeliveryZone.objects.filter(restaurant_id=zone["restaurant_id"]).exists()
    response = client.get(DELIVERY, query)
    assert response.status_code == 302
    assert response["Location"] == f"/admin/delivery?restaurant_id={zone['restaurant_id']}"
    assert "no-store" in response.headers["Cache-Control"]


def test_legacy_delivery_edit_returns_410_without_mutation(client, zone):
    existing = DeliveryZone.objects.create(
        restaurant_id=zone["restaurant_id"],
        name="City centre",
        priority=10,
        enabled=True,
        south="31.900000",
        north="32.100000",
        west="35.100000",
        east="35.300000",
    )
    edit = {**zone, "zone_id": str(existing.pk), "revision": "1", "name": "Central"}
    result = client.post(DELIVERY, edit)
    assert result.status_code == 410
    assert result.json() == {"error": "legacy_html_retired"}
    assert "no-store" in result.headers["Cache-Control"]
    existing.refresh_from_db()
    assert existing.name == "City centre"
    assert existing.revision == 1
    audit = client.get(CONSOLE + "/audit")
    assert audit.status_code == 302
    assert audit["Location"] == "/admin/audit"


def test_only_staff_with_operations_permission_and_current_grant(client, zone):
    assert client.post(DELIVERY, {**zone, "grant_id": zone["grant_id"] + 1}).status_code == 403
    client.cookies.clear()
    query = {"restaurant_id": zone["restaurant_id"]}
    assert client.get(DELIVERY, query).status_code == 401
    login(client, employee().email)
    assert client.get(DELIVERY, query).status_code == 403
    assert client.post(DELIVERY, zone).status_code == 403


def test_invalid_identifiers_are_rejected(client, zone):
    assert client.get(DELIVERY, {"restaurant_id": "bad"}).status_code == 404
    assert client.post(DELIVERY, {**zone, "zone_id": "bad"}).status_code == 410
