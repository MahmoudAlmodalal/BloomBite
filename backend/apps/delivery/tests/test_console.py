import re

import pytest

from apps.accounts.tests.test_console import CONSOLE, fields
from apps.accounts.tests.test_lifecycle import admin_login, employee, login

pytestmark = pytest.mark.django_db
DELIVERY = CONSOLE + "/delivery"


@pytest.fixture
def zone(client):
    user = admin_login(client)
    user.language = "en"
    user.save()
    grant_id = client.get("/api/v1/auth/session").json()["grant_id"]
    detail = client.post(CONSOLE, {"action": "create", "slug": "pie", "grant_id": grant_id})
    restaurant_id = fields(detail)["restaurant_id"]
    return {
        "restaurant_id": restaurant_id,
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


def test_operator_configures_merchant_delivery(client, zone):
    query = {"restaurant_id": zone["restaurant_id"]}
    detail = client.get(CONSOLE, query).content.decode()
    assert f"{DELIVERY}?restaurant_id={zone['restaurant_id']}" in detail
    assert client.post(DELIVERY, zone).status_code == 200
    response = client.get(DELIVERY, query)
    assert response.status_code == 200
    assert "no-store" in response.headers["Cache-Control"]
    html = response.content.decode()
    for value in ("City centre", "31.900000", "35.300000", "10", "12.50", "50.00", "ILS"):
        assert f'value="{value}"' in html
    assert 'name="merchant-enabled" checked' in html
    assert 'name="platform-enabled" checked' not in html
    assert "required" not in re.search(r'<input [^>]*name="platform-fee"[^>]*>', html)[0]


def test_disable_and_replace_one_mode_without_stale_overwrites(client, zone):
    response = client.post(DELIVERY, zone)
    html = response.content.decode()
    edit = {
        **zone,
        "zone_id": re.search(r'name="zone_id" value="([0-9]+)"', html)[1],
        "revision": "1",
        "name": "Central",
        "north": "32.5",
        "platform-enabled": "on",
        "platform-fee": "9.50",
        "platform-minimum_subtotal": "0",
        "platform-currency": "ILS",
    }
    del edit["merchant-enabled"]
    assert client.post(DELIVERY, edit).status_code == 200
    assert client.post(DELIVERY, edit).status_code == 409
    html = client.get(DELIVERY, {"restaurant_id": zone["restaurant_id"]}).content.decode()
    assert "Central" in html and "City centre" not in html
    assert 'value="32.500000"' in html
    assert 'name="platform-enabled" checked' in html and 'value="9.50"' in html
    assert 'name="merchant-enabled" checked' not in html
    del edit["enabled"]
    result = client.post(DELIVERY, {**edit, "revision": "2"})
    assert result.status_code == 200
    assert 'name="enabled" checked' not in result.content.decode()
    audit = client.get(CONSOLE + "/audit").content.decode()
    assert "delivery_zone" in audit and "Central" not in audit
    assert "revision = 3" in audit


def test_only_staff_with_operations_permission_and_current_grant(client, zone):
    assert client.post(DELIVERY, {**zone, "grant_id": zone["grant_id"] + 1}).status_code == 403
    client.cookies.clear()
    query = {"restaurant_id": zone["restaurant_id"]}
    assert client.get(DELIVERY, query).status_code == 401
    login(client, employee().email)
    assert client.get(DELIVERY, query).status_code == 403
    assert client.post(DELIVERY, zone).status_code == 403


def test_incomplete_or_unapproved_terms_and_invalid_areas_cannot_be_saved(client, zone):
    for invalid in (
        {"merchant-fee": "-0.01"},
        {"merchant-fee": "0.001"},
        {"merchant-minimum_subtotal": ""},
        {"merchant-currency": "BAD"},
        {"merchant-currency": "ils"},
        {"platform-enabled": "on"},
        {"enabled": "false"},
        {"name": "  "},
        {"south": "32.1"},
        {"north": "90.01"},
        {"west": "35.4"},
        {"east": "180.01"},
        {"priority": ""},
        {"priority": "-1"},
    ):
        assert client.post(DELIVERY, {**zone, **invalid}).status_code == 400, invalid
    html = client.get(DELIVERY, {"restaurant_id": zone["restaurant_id"]}).content.decode()
    assert "City centre" not in html


def test_overlapping_zones_require_distinct_priorities(client, zone):
    assert client.post(DELIVERY, zone).status_code == 200
    inner = {**zone, "name": "Old town", "west": "35.2"}
    conflict = client.post(DELIVERY, inner)
    assert conflict.status_code == 409
    assert "different priority" in conflict.content.decode()
    response = client.post(DELIVERY, {**inner, "priority": 11})
    assert response.status_code == 200
    html = response.content.decode()
    assert html.index("Old town") < html.index("City centre")


def test_invalid_identifiers_are_rejected(client, zone):
    assert client.get(DELIVERY, {"restaurant_id": "bad"}).status_code == 404
    assert client.post(DELIVERY, {**zone, "zone_id": "bad"}).status_code == 404
