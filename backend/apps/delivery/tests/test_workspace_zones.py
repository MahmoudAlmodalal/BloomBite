import pytest
from django.test import Client
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.tests.test_lifecycle import PASSWORD, login, post
from apps.accounts.tests.test_team import member, restaurant
from apps.catalog.tests.api.helpers import SPEC
from apps.delivery.coverage import coverage
from apps.delivery.models import DeliveryZone
from apps.delivery.tests.test_owner import area

pytestmark = pytest.mark.django_db
WORKSPACE = "workspace/delivery"
URL = "/api/v1/" + WORKSPACE
SPEC_WORKSPACE = "/workspace/delivery"


def _check_schema(payload, schema):
    Draft202012Validator(
        {"components": SPEC["components"], **schema}, format_checker=FormatChecker()
    ).validate(payload)


def _validate_response(response, method, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    cache_directives = {d.strip() for d in response["Cache-Control"].split(",")}
    assert {"private", "no-store"} <= cache_directives, response["Cache-Control"]
    definition = SPEC["paths"][SPEC_WORKSPACE][method]["responses"][str(status)]
    data = response.json()
    _check_schema(data, definition["content"]["application/json"]["schema"])
    return data


def _validate_request(payload):
    schema = SPEC["paths"][SPEC_WORKSPACE]["post"]["requestBody"]["content"]["application/json"][
        "schema"
    ]
    _check_schema(payload, schema)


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
    _validate_response(response, "get", 200)

    assert _validate_response(client.get(URL), "get", 403) == {"error": "forbidden"}
    assert _validate_response(client.get(URL, {"grant_id": grant, "extra": "1"}), "get", 400) == {
        "error": "invalid"
    }
    assert _validate_response(client.get(URL, {"grant_id": grant + 999}), "get", 403) == {
        "error": "forbidden"
    }
    assert _validate_response(
        client.get(URL, {"grant_id": grant}, HTTP_X_IDENTITY_ID=str(user.pk + 1)), "get", 401
    ) == {"error": "unauthorized"}
    assert _validate_response(client.delete(URL), "get", 405) == {"error": "method_not_allowed"}


@pytest.mark.parametrize("role", ["manager", "kitchen"])
def test_non_owner_restaurant_roles_are_denied(role):
    place = restaurant("scoped")
    _, (staff, staff_grant) = member(f"{role}@example.com", place, role)
    zone = area(place)

    assert _validate_response(staff.get(URL, {"grant_id": staff_grant}), "get", 403) == {
        "error": "forbidden"
    }
    payload = {
        "grant_id": staff_grant,
        "zone_id": zone.pk,
        "revision": zone.revision,
        "mode": "merchant",
    }
    _validate_request(payload)
    denied = post(staff, WORKSPACE, **payload)
    assert _validate_response(denied, "post", 403) == {"error": "forbidden"}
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
    _validate_request(payload)
    no_token = csrf_client.post(URL, payload, content_type="application/json")
    assert no_token.status_code == 403
    assert coverage(place.pk, {"latitude": "31.500000", "longitude": "34.500000"}) == {
        "eligible": False
    }

    ok = _post_csrf(csrf_client, WORKSPACE, **payload)
    _validate_response(ok, "post", 200)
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

    save_own = {"grant_id": grant, "zone_id": own_zone.pk, "revision": 1, "mode": "merchant"}
    _validate_request(save_own)
    _validate_response(post(client, WORKSPACE, **save_own), "post", 200)

    edit_other = {"grant_id": grant, "zone_id": other_zone.pk, "revision": 1, "mode": ""}
    _validate_request(edit_other)
    assert _validate_response(post(client, WORKSPACE, **edit_other), "post", 404) == {
        "error": "not_found"
    }

    invalid_mode = {"grant_id": grant, "zone_id": own_zone.pk, "revision": 2, "mode": "platform"}
    _validate_request(invalid_mode)
    assert _validate_response(post(client, WORKSPACE, **invalid_mode), "post", 409) == {
        "error": "delivery_unavailable"
    }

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
    assert _validate_response(
        customer_client.get(URL, {"grant_id": customer_grant.pk}), "get", 403
    ) == {"error": "forbidden"}
    customer_payload = {
        "grant_id": customer_grant.pk,
        "zone_id": zone.pk,
        "revision": 1,
        "mode": "merchant",
    }
    _validate_request(customer_payload)
    assert _validate_response(post(customer_client, WORKSPACE, **customer_payload), "post", 403) == {
        "error": "forbidden"
    }

    assert post(customer_client, "workspace/select", grant_id=platform_grant.pk).status_code == 403
