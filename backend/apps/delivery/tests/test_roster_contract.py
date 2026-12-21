"""OpenAPI contract, auth/MFA/CSRF, association, conflict, and coverage tests for #144."""

import uuid
from datetime import timedelta

import pytest
from django.http import HttpResponse
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.core import _digest
from apps.accounts.models import Grant, LoginSession, OperatorEvent, User
from apps.catalog.models import Restaurant
from apps.catalog.tests.api.helpers import SPEC
from apps.delivery.models import Driver

DRIVERS = "/api/v1/staff/drivers"
FLEETS = "/api/v1/staff/fleets"
SHIFT = "/api/v1/delivery/driver"
SESSION = "/api/v1/auth/session"
CSRF = "/api/v1/auth/csrf"
LEGACY_ROSTER = "/api/v1/staff/console/drivers"


def _check_schema(payload, schema):
    Draft202012Validator(
        {"components": SPEC["components"], **schema}, format_checker=FormatChecker()
    ).validate(payload)


def _validate(response, spec_path, method, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
    definition = SPEC["paths"][spec_path][method]["responses"][str(status)]
    data = response.json()
    _check_schema(data, definition["content"]["application/json"]["schema"])
    return data


def _validate_post_body(payload):
    schema = SPEC["paths"]["/staff/drivers"]["post"]["requestBody"]["content"][
        "application/json"
    ]["schema"]
    _check_schema(payload, schema)


def _session_client(user, grant, *, mfa_verified=True, native=False, active=True, csrf=False):
    if not active:
        grant.active = False
        grant.save(update_fields=["active"])
    token = f"dr-{user.pk}-{grant.pk}-{uuid.uuid4().hex[:8]}"
    LoginSession.objects.create(
        user=user,
        grant=grant,
        mfa_verified=mfa_verified,
        native=native,
        token_digest=_digest(token),
        expires_at=timezone.now() + timedelta(hours=1),
    )
    if native:
        return Client(HTTP_AUTHORIZATION=f"Bearer {token}")
    client = Client(enforce_csrf_checks=csrf)
    client.cookies["bb_session"] = token
    return client


def _make_user(email, *, role="driver", restaurant=None, member_role="", **grant_flags):
    user = User.objects.create_user(
        email, "Sample-Password!", is_verified=True, language="en", theme="light"
    )
    grant = Grant.objects.create(
        user=user, role=role, restaurant=restaurant, member_role=member_role, **grant_flags
    )
    return user, grant


def _make_restaurant(slug, *, name_en, name_ar, is_visible=True):
    return Restaurant.objects.create(
        slug=slug,
        name_en=name_en,
        name_ar=name_ar,
        description_en=f"{name_en} description",
        description_ar=f"وصف {name_ar}",
        is_visible=is_visible,
    )


def _post_json(client, payload, **headers):
    return client.post(DRIVERS, payload, content_type="application/json", **headers)


@pytest.mark.django_db
def test_roster_enforces_auth_mfa_roles_native_and_methods():
    cafe = _make_restaurant(
        "roster-cafe", name_en="Roster Cafe", name_ar="مقهى الأسطول", is_visible=True
    )
    _, driver_grant = _make_user("rd-drv@example.test", role="driver")

    anon = Client()
    assert _validate(anon.get(DRIVERS), "/staff/drivers", "get", 401) == {"error": "unauthorized"}
    assert _validate(anon.get(FLEETS), "/staff/fleets", "get", 401) == {"error": "unauthorized"}
    assert _validate(_post_json(anon, {}), "/staff/drivers", "post", 401) == {
        "error": "unauthorized"
    }

    # Customer, driver, restaurant owner, support-only, finance-only -> 403.
    denied_specs = [
        ("rd-cust@example.test", "customer", None, "", {}),
        ("rd-owner@example.test", "restaurant", cafe, "owner", {}),
        ("rd-supp@example.test", "platform", None, "", {"support": True}),
        ("rd-fin@example.test", "platform", None, "", {"finance": True}),
    ]
    for email, role, rest, member_role, flags in denied_specs:
        user, grant = _make_user(email, role=role, restaurant=rest, member_role=member_role, **flags)
        c = _session_client(user, grant)
        assert _validate(c.get(DRIVERS), "/staff/drivers", "get", 403) == {"error": "forbidden"}
        assert _validate(c.get(FLEETS), "/staff/fleets", "get", 403) == {"error": "forbidden"}
        payload = {
            "grant_id": grant.pk,
            "driver_id": driver_grant.pk,
            "revision": 1,
            "action": "approve",
            "fleet": str(cafe.pk),
        }
        assert _validate(_post_json(c, payload), "/staff/drivers", "post", 403) == {
            "error": "forbidden"
        }

    # Unverified MFA platform operations -> 403.
    nomfa_user, nomfa_grant = _make_user("rd-nomfa@example.test", role="platform", operations=True)
    nomfa = _session_client(nomfa_user, nomfa_grant, mfa_verified=False)
    assert _validate(nomfa.get(DRIVERS), "/staff/drivers", "get", 403) == {"error": "forbidden"}
    assert _validate(nomfa.get(FLEETS), "/staff/fleets", "get", 403) == {"error": "forbidden"}

    # Native Bearer operations -> 403, while native auth/session still works (Flutter intact).
    nat_user, nat_grant = _make_user("rd-nat@example.test", role="platform", operations=True)
    nat = _session_client(nat_user, nat_grant, native=True)
    assert _validate(nat.get(DRIVERS), "/staff/drivers", "get", 403) == {"error": "forbidden"}
    assert _validate(nat.get(FLEETS), "/staff/fleets", "get", 403) == {"error": "forbidden"}
    assert nat.get(SESSION).status_code == 200

    # Revoked grant -> 401.
    rev_user, rev_grant = _make_user("rd-rev@example.test", role="platform", operations=True)
    rev = _session_client(rev_user, rev_grant, active=False)
    assert _validate(rev.get(DRIVERS), "/staff/drivers", "get", 401) == {"error": "unauthorized"}

    # Mismatched X-Identity-ID -> 401; PUT/PATCH/DELETE -> 405.
    ops_user, ops_grant = _make_user("rd-ops@example.test", role="platform", operations=True)
    ops = _session_client(ops_user, ops_grant)
    assert _validate(
        ops.get(DRIVERS, HTTP_X_IDENTITY_ID=str(ops_user.pk + 1)), "/staff/drivers", "get", 401
    ) == {"error": "unauthorized"}
    for method in ("put", "patch", "delete"):
        assert _validate(getattr(ops, method)(DRIVERS), "/staff/drivers", "get", 405) == {
            "error": "method_not_allowed"
        }
        assert _validate(getattr(ops, method)(FLEETS), "/staff/fleets", "get", 405) == {
            "error": "method_not_allowed"
        }
    assert _validate(ops.post(FLEETS, {}, content_type="application/json"), "/staff/fleets", "get", 405) == {
        "error": "method_not_allowed"
    }
    assert not Driver.objects.exists()


@pytest.mark.django_db
def test_roster_post_enforces_csrf_and_updates_atomically():
    ops_user, ops_grant = _make_user("rd-csrf@example.test", role="platform", operations=True)
    _, drv_grant = _make_user("rd-csrf-d@example.test", role="driver")
    client = _session_client(ops_user, ops_grant, csrf=True)
    payload = {
        "grant_id": ops_grant.pk,
        "driver_id": drv_grant.pk,
        "revision": 1,
        "action": "approve",
        "fleet": "platform",
    }
    _validate_post_body(payload)

    denied = _post_json(client, payload, HTTP_X_IDENTITY_ID=str(ops_user.pk))
    assert denied.status_code == 403
    assert not Driver.objects.exists()

    csrf_token = client.get(CSRF).json()["csrfToken"]
    ok = _post_json(
        client,
        payload,
        HTTP_X_CSRFTOKEN=csrf_token,
        HTTP_X_IDENTITY_ID=str(ops_user.pk),
    )
    data = _validate(ok, "/staff/drivers", "post", 200)
    assert data["item"]["state"] == "approved"
    assert data["item"]["fleet_key"] == "platform"
    assert data["target_fleet"]["approved_count"] == 1


@pytest.mark.django_db
def test_roster_reads_filter_paginate_and_aggregate_fleet_coverage(settings):
    settings.PLATFORM_DRIVERS_ENABLED = True
    settings.MERCHANT_DRIVERS_ENABLED = False
    ops_user, ops_grant = _make_user("rd-list@example.test", role="platform", can_manage=True)
    client = _session_client(ops_user, ops_grant)

    cafe = _make_restaurant(
        "alpha-cafe", name_en="Alpha Cafe", name_ar="ألفا", is_visible=True
    )
    bistro = _make_restaurant(
        "beta-bistro", name_en="Beta Bistro", name_ar="بيتا", is_visible=False
    )
    _, pending_grant = _make_user("a-pending@example.test", role="driver")
    _, plat_avail = _make_user("b-plat-avail@example.test", role="driver")
    _, plat_susp = _make_user("c-plat-susp@example.test", role="driver")
    _, cafe_avail = _make_user("d-cafe-avail@example.test", role="driver")
    Driver.objects.create(grant=plat_avail, restaurant=None, approved=True, available=True)
    Driver.objects.create(grant=plat_susp, restaurant=None, approved=False, available=False)
    Driver.objects.create(grant=cafe_avail, restaurant=cafe, approved=True, available=True)

    # Closed driver excluded from roster and fleet counts.
    closed_user = User.objects.create_user(
        "z-closed@example.test",
        "Sample-Password!",
        is_verified=True,
        closed_at=timezone.now(),
    )
    Grant.objects.create(user=closed_user, role="driver")

    all_res = _validate(client.get(DRIVERS), "/staff/drivers", "get", 200)
    assert all_res["total_count"] == 4
    assert all_res["platform_enabled"] is True
    assert all_res["merchant_enabled"] is False
    assert all_res["current_grant_id"] == ops_grant.pk
    assert {f["key"] for f in all_res["fleets"]} == {"platform", str(cafe.pk), str(bistro.pk)}
    assert all_res["links"]["legacy_roster"] == LEGACY_ROSTER

    # Filter by fleet & status & pagination.
    pending_res = _validate(client.get(f"{DRIVERS}?fleet=pending"), "/staff/drivers", "get", 200)
    assert [row["id"] for row in pending_res["items"]] == [pending_grant.pk]
    assert pending_res["links"]["legacy_roster"] == f"{LEGACY_ROSTER}?fleet=pending"

    cafe_res = _validate(client.get(f"{DRIVERS}?fleet={cafe.pk}"), "/staff/drivers", "get", 200)
    assert [row["id"] for row in cafe_res["items"]] == [cafe_avail.pk]
    assert cafe_res["items"][0]["eligible"] is False  # merchant drivers disabled

    susp_res = _validate(client.get(f"{DRIVERS}?status=suspended"), "/staff/drivers", "get", 200)
    assert [row["id"] for row in susp_res["items"]] == [plat_susp.pk]

    p1 = _validate(client.get(f"{DRIVERS}?page=1&page_size=2"), "/staff/drivers", "get", 200)
    p2 = _validate(client.get(f"{DRIVERS}?page=2&page_size=2"), "/staff/drivers", "get", 200)
    assert len(p1["items"]) == 2 and p1["has_next"] is True
    assert len(p2["items"]) == 2 and p2["has_previous"] is True
    assert not ({r["id"] for r in p1["items"]} & {r["id"] for r in p2["items"]})

    # Unknown valid UUID in drivers filter matches legacy (200 empty).
    empty_res = _validate(
        client.get(f"{DRIVERS}?fleet={uuid.uuid4()}"), "/staff/drivers", "get", 200
    )
    assert empty_res["items"] == []

    # Invalid/duplicate query params -> 400.
    assert _validate(client.get(f"{DRIVERS}?fleet=bogus"), "/staff/drivers", "get", 400) == {
        "error": "invalid_fleet"
    }
    assert _validate(client.get(f"{DRIVERS}?status=bogus"), "/staff/drivers", "get", 400) == {
        "error": "invalid_status"
    }
    assert _validate(client.get(f"{DRIVERS}?page=0"), "/staff/drivers", "get", 400) == {
        "error": "invalid_page"
    }
    assert _validate(client.get(f"{DRIVERS}?page_size=51"), "/staff/drivers", "get", 400) == {
        "error": "invalid_page_size"
    }
    assert _validate(client.get(f"{DRIVERS}?email=x@y.z"), "/staff/drivers", "get", 400) == {
        "error": "invalid_query"
    }
    assert _validate(
        client.get(f"{DRIVERS}?fleet=platform&fleet=pending"), "/staff/drivers", "get", 400
    ) == {"error": "invalid_query"}

    # Fleet coverage overview + selected fleet roster.
    fleets_res = _validate(client.get(FLEETS), "/staff/fleets", "get", 200)
    assert fleets_res["pending_count"] == 1
    assert fleets_res["selected_fleet"] is None
    by_key = {f["key"]: f for f in fleets_res["fleets"]}
    assert by_key["platform"]["approved_count"] == 1
    assert by_key["platform"]["available_count"] == 1
    assert by_key["platform"]["suspended_count"] == 1
    assert by_key["platform"]["eligible_count"] == 1
    assert by_key[str(cafe.pk)]["approved_count"] == 1
    assert by_key[str(cafe.pk)]["eligible_count"] == 0
    assert by_key[str(cafe.pk)]["delivery_console_href"] == (
        f"/api/v1/staff/console/delivery?restaurant_id={cafe.pk}"
    )

    plat_detail = _validate(client.get(f"{FLEETS}?fleet=platform"), "/staff/fleets", "get", 200)
    assert plat_detail["selected_fleet"]["key"] == "platform"
    assert {r["id"] for r in plat_detail["selected_drivers"]} == {plat_avail.pk, plat_susp.pk}
    assert {r["id"] for r in plat_detail["assignable_drivers"]} == {
        pending_grant.pk,
        plat_susp.pk,
        cafe_avail.pk,
    }

    pend_detail = _validate(client.get(f"{FLEETS}?fleet=pending"), "/staff/fleets", "get", 200)
    assert pend_detail["selected_fleet"] is None
    assert [r["id"] for r in pend_detail["selected_drivers"]] == [pending_grant.pk]

    assert _validate(client.get(f"{FLEETS}?fleet=bogus"), "/staff/fleets", "get", 400) == {
        "error": "invalid_fleet"
    }
    assert _validate(client.get(f"{FLEETS}?fleet={uuid.uuid4()}"), "/staff/fleets", "get", 404) == {
        "error": "fleet_not_found"
    }


@pytest.mark.django_db
def test_associations_invalid_conflicts_scope_session_revocation_and_flutter(settings):
    settings.PLATFORM_DRIVERS_ENABLED = True
    settings.MERCHANT_DRIVERS_ENABLED = True
    ops_user, ops_grant = _make_user("rd-act@example.test", role="platform", operations=True)
    ops_self_driver = Grant.objects.create(user=ops_user, role="driver")
    drv_user, drv_grant = _make_user("rd-target@example.test", role="driver")
    cust_grant = Grant.objects.create(user=drv_user, role="customer")
    cafe = _make_restaurant(
        "act-cafe", name_en="Act Cafe", name_ar="مقهى أكت", is_visible=False
    )
    other = _make_restaurant(
        "act-other", name_en="Act Other", name_ar="مقهى آخر", is_visible=True
    )

    ops = _session_client(ops_user, ops_grant)
    customer_client = _session_client(drv_user, cust_grant)

    base = {"grant_id": ops_grant.pk, "driver_id": drv_grant.pk, "revision": 1}

    # Invalid associations, non-driver, suspend pending, extra keys, wrong scope, self-edit.
    assert _validate(
        _post_json(ops, {**base, "action": "approve", "fleet": "invalid"}),
        "/staff/drivers",
        "post",
        400,
    ) == {"error": "invalid_fleet"}
    assert _validate(
        _post_json(ops, {**base, "action": "approve", "fleet": "pending"}),
        "/staff/drivers",
        "post",
        400,
    ) == {"error": "invalid_fleet"}
    assert _validate(
        _post_json(ops, {**base, "action": "approve", "fleet": str(uuid.uuid4())}),
        "/staff/drivers",
        "post",
        400,
    ) == {"error": "invalid_change"}
    assert _validate(
        _post_json(ops, {**base, "driver_id": ops_grant.pk, "action": "approve", "fleet": "platform"}),
        "/staff/drivers",
        "post",
        400,
    ) == {"error": "invalid_change"}
    assert _validate(
        _post_json(ops, {**base, "action": "suspend", "fleet": "platform"}),
        "/staff/drivers",
        "post",
        400,
    ) == {"error": "invalid_change"}
    assert _validate(
        _post_json(ops, {**base, "action": "approve", "fleet": "platform", "extra": 1}),
        "/staff/drivers",
        "post",
        400,
    ) == {"error": "invalid"}
    assert _validate(
        _post_json(ops, {**base, "grant_id": ops_grant.pk + 1, "action": "approve", "fleet": "platform"}),
        "/staff/drivers",
        "post",
        403,
    ) == {"error": "forbidden"}
    assert _validate(
        _post_json(ops, {**base, "driver_id": ops_self_driver.pk, "action": "approve", "fleet": "platform"}),
        "/staff/drivers",
        "post",
        403,
    ) == {"error": "forbidden"}
    assert not Driver.objects.exists()

    # Approve to platform.
    approve = {**base, "action": "approve", "fleet": "platform"}
    _validate_post_body(approve)
    r1 = _validate(_post_json(ops, approve), "/staff/drivers", "post", 200)
    assert r1["item"]["revision"] == 2
    assert r1["item"]["fleet_key"] == "platform"
    assert r1["target_fleet"]["approved_count"] == 1

    # No-op reassignment to same fleet -> 400.
    assert _validate(
        _post_json(ops, {**base, "revision": 2, "action": "approve", "fleet": "platform"}),
        "/staff/drivers",
        "post",
        400,
    ) == {"error": "invalid_change"}

    # Stale revision -> 409 conflict without unintended reassignment.
    assert _validate(
        _post_json(ops, {**base, "revision": 1, "action": "approve", "fleet": str(cafe.pk)}),
        "/staff/drivers",
        "post",
        409,
    ) == {"error": "conflict"}
    assert Driver.objects.get(grant=drv_grant).restaurant_id is None

    # Flutter/native driver client toggles availability, then reassignment revokes driver session only.
    drv_native = _session_client(drv_user, drv_grant, native=True)
    shift = drv_native.post(
        SHIFT, {"grant_id": drv_grant.pk, "available": True}, content_type="application/json"
    )
    assert shift.status_code == 200 and shift.json()["eligible"] is True

    reassign = {**base, "revision": 2, "action": "approve", "fleet": str(cafe.pk)}
    r2 = _validate(_post_json(ops, reassign), "/staff/drivers", "post", 200)
    assert r2["item"]["fleet_key"] == str(cafe.pk)
    assert r2["item"]["available"] is False
    assert r2["item"]["revision"] == 3
    assert drv_native.get(SHIFT, {"grant_id": drv_grant.pk}).status_code == 401
    assert customer_client.get(SESSION).status_code == 200
    assert not Driver.objects.eligible_for("platform", other.pk).exists()
    assert not Driver.objects.eligible_for("merchant", cafe.pk).exists()

    # Suspend driver & confirm audit trail.
    suspend = {**base, "revision": 3, "action": "suspend", "fleet": str(cafe.pk)}
    r3 = _validate(_post_json(ops, suspend), "/staff/drivers", "post", 200)
    assert r3["item"]["state"] == "suspended"
    assert r3["item"]["revision"] == 4
    assert r3["target_fleet"]["approved_count"] == 0
    assert r3["target_fleet"]["suspended_count"] == 1
    assert OperatorEvent.objects.filter(action="driver_approve", target_user_id=drv_user.pk).count() == 2
    assert OperatorEvent.objects.filter(action="driver_suspend", target_user_id=drv_user.pk).count() == 1


def test_html_substitution_rejected():
    with pytest.raises(AssertionError, match="text/html"):
        _validate(HttpResponse("<html>Drivers</html>"), "/staff/drivers", "get", 200)
