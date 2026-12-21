import pytest
from django.test import Client

from apps.accounts.tests.test_lifecycle import PASSWORD, login, post
from apps.accounts.tests.test_team import member, restaurant
from apps.delivery.coverage import coverage
from apps.delivery.models import DeliveryZone
from apps.delivery.tests.test_owner import area

pytestmark = pytest.mark.django_db
WORKSPACE = "workspace/delivery"
URL = "/api/v1/" + WORKSPACE


def _csrf(client):
    return client.get("/api/v1/auth/csrf").json()["csrfToken"]


def _post_csrf(client, path, **data):
    return client.post(
        "/api/v1/" + path,
        data,
        content_type="application/json",
        HTTP_X_CSRFTOKEN=_csrf(client),
    )


def test_workspace_delivery_sets_no_store_and_rejects_bad_queries_and_identity_mismatch():
    place = restaurant("first")
    user, (client, grant) = member("owner-cache@example.com", place, "owner")
    area(place)

    response = client.get(URL, {"grant_id": grant})
    assert response.status_code == 200
    assert "no-store" in response["Cache-Control"]

    assert client.get(URL).status_code == 403
    assert client.get(URL, {"grant_id": grant, "extra": "1"}).status_code == 400
    assert client.get(URL, {"grant_id": grant + 999}).status_code == 403
    assert client.get(URL, {"grant_id": grant}, HTTP_X_IDENTITY_ID=str(user.pk + 1)).status_code == 401


@pytest.mark.parametrize("role", ["manager", "kitchen"])
def test_non_owner_restaurant_roles_are_denied(role):
    place = restaurant("scoped")
    _, (staff, staff_grant) = member(f"{role}@example.com", place, role)
    zone = area(place)

    assert staff.get(URL, {"grant_id": staff_grant}).status_code == 403
    denied = post(
        staff,
        WORKSPACE,
        grant_id=staff_grant,
        zone_id=zone.pk,
        revision=zone.revision,
        mode="merchant",
    )
    assert denied.status_code == 403
    zone.refresh_from_db()
    assert zone.selected_mode == ""


def test_cookie_post_enforces_csrf_and_leaves_coverage_unchanged():
    place = restaurant("csrf-cafe")
    place.is_visible = True
    place.save(update_fields=["is_visible"])
    user, _ = member("owner-csrf@example.com", place, "owner")
    zone = area(place)

    csrf_client = Client(enforce_csrf_checks=True)
    grants = csrf_client.post(
        "/api/v1/auth/login",
        {"email": user.email, "password": PASSWORD},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=_csrf(csrf_client),
    ).json()["grants"]
    owner_grant = next(g["id"] for g in grants if g["role"] == "restaurant")
    assert _post_csrf(csrf_client, "workspace/select", grant_id=owner_grant).status_code == 200

    payload = {"grant_id": owner_grant, "zone_id": zone.pk, "revision": 1, "mode": "merchant"}
    no_token = csrf_client.post(URL, payload, content_type="application/json")
    assert no_token.status_code == 403
    assert coverage(place.pk, {"latitude": "31.500000", "longitude": "34.500000"}) == {
        "eligible": False
    }

    ok = _post_csrf(csrf_client, WORKSPACE, **payload)
    assert ok.status_code == 200
    assert coverage(place.pk, {"latitude": "31.500000", "longitude": "34.500000"}) == {
        "eligible": True,
        "mode": "merchant",
        "fee": "8.50",
        "minimum_subtotal": "35.00",
        "currency": "ILS",
    }
    assert coverage(place.pk, {"latitude": "33.500000", "longitude": "34.500000"}) == {
        "eligible": False
    }


def test_foreign_edit_and_invalid_mode_leave_saved_coverage_unchanged():
    first = restaurant("alpha")
    second = restaurant("beta")
    first.is_visible = True
    second.is_visible = True
    first.save(update_fields=["is_visible"])
    second.save(update_fields=["is_visible"])

    _, (client, grant) = member("owner-alpha@example.com", first, "owner")
    own_zone = area(first, name="Alpha Zone")
    other_zone = DeliveryZone.objects.create(
        restaurant=second,
        name="Beta Zone",
        south=31,
        north=32,
        west=34,
        east=35,
        enabled=True,
        priority=1,
        selected_mode="merchant",
    )
    other_zone.options.create(
        mode="merchant", enabled=True, fee="9.00", minimum_subtotal="40.00", currency="ILS"
    )

    assert (
        post(client, WORKSPACE, grant_id=grant, zone_id=own_zone.pk, revision=1, mode="merchant")
        .status_code
        == 200
    )
    assert (
        post(client, WORKSPACE, grant_id=grant, zone_id=other_zone.pk, revision=1, mode="")
        .status_code
        == 404
    )
    assert (
        post(client, WORKSPACE, grant_id=grant, zone_id=own_zone.pk, revision=2, mode="platform")
        .status_code
        == 409
    )

    other_zone.refresh_from_db()
    assert other_zone.selected_mode == "merchant"
    assert coverage(second.pk, {"latitude": "31.500000", "longitude": "34.500000"})["eligible"]
    assert coverage(first.pk, {"latitude": "31.500000", "longitude": "34.500000"})["eligible"]


def test_platform_and_customer_grants_cannot_read_workspace_delivery():
    place = restaurant("isolated")
    zone = area(place)
    user = member("dual-role@example.com", place, "owner")[0]
    customer_grant = user.grants.create(role="customer")
    platform_grant = user.grants.create(role="platform", operations=True)

    customer_client = Client()
    login(customer_client, user.email)
    assert customer_client.get(URL, {"grant_id": customer_grant.pk}).status_code == 403
    assert post(
        customer_client,
        WORKSPACE,
        grant_id=customer_grant.pk,
        zone_id=zone.pk,
        revision=1,
        mode="merchant",
    ).status_code == 403

    assert post(customer_client, "workspace/select", grant_id=platform_grant.pk).status_code == 403
