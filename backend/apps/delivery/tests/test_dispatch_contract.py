"""OpenAPI contract, auth, CSRF, race, and zone tests for /api/v1/staff/dispatch and /api/v1/staff/delivery-zones."""

import json
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier

import pytest
from django.db import connections
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.core import _digest
from apps.accounts.models import LoginSession, OperatorEvent
from apps.catalog.tests.api.helpers import SPEC
from apps.delivery.models import DeliveryZone, Driver
from apps.orders.models import Trip, TripOffer
from apps.orders.tests.test_expiry_and_console import (
    _make_order,
    _make_restaurant,
    _make_user,
    _platform_cookie_client,
)

DISPATCH_URL = "/api/v1/staff/dispatch"
ZONES_URL = "/api/v1/staff/delivery-zones"
LEGACY_DISPATCH_URL = "/api/v1/staff/console/dispatch"
LEGACY_DELIVERY_URL = "/api/v1/staff/console/delivery"

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _dispatch_settings(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    settings.PLATFORM_DRIVERS_ENABLED = True
    settings.MERCHANT_DRIVERS_ENABLED = True


def _check_response(response, path_key, method, status, *, require_headers=True):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    if require_headers:
        assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
        assert response.get("X-Content-Type-Options") == "nosniff"
    schema = SPEC["paths"][path_key][method]["responses"][str(status)]["content"][
        "application/json"
    ]["schema"]
    data = response.json()
    Draft202012Validator(
        {"components": SPEC["components"], **schema},
        format_checker=FormatChecker(),
    ).validate(data)
    return data


def _session_client(user, grant, *, mfa_verified=True, native=False, enforce_csrf=False):
    token = f"ds-{user.pk}-{grant.pk}-{int(mfa_verified)}-{int(native)}-{uuid.uuid4().hex[:8]}"
    LoginSession.objects.create(
        user=user,
        grant=grant,
        mfa_verified=mfa_verified,
        native=native,
        token_digest=_digest(token),
        expires_at=timezone.now() + timedelta(hours=1),
    )
    if native:
        return Client(HTTP_AUTHORIZATION=f"Bearer {token}", enforce_csrf_checks=enforce_csrf)
    client = Client(enforce_csrf_checks=enforce_csrf)
    client.cookies["bb_session"] = token
    return client


def _csrf_token(client):
    resp = client.get("/api/v1/auth/csrf")
    assert resp.status_code == 200
    return resp.json()["csrfToken"]


def _post_json(client, url, payload, *, csrf_token=None, **headers):
    extra = dict(headers)
    if csrf_token is not None:
        extra["HTTP_X_CSRFTOKEN"] = csrf_token
    return client.post(url, data=json.dumps(payload), content_type="application/json", **extra)


def _make_driver(email, *, restaurant=None, approved=True, available=True, name="Driver"):
    user = _make_user(email)
    user.name = name
    user.save(update_fields=["name"])
    grant = user.grants.create(role="driver")
    return Driver.objects.create(
        grant=grant, restaurant=restaurant, approved=approved, available=available
    )


def _make_platform_trip(restaurant, customer, *, order_status="ready", delivery_status="pending"):
    order = _make_order(customer, restaurant, order_status=order_status)
    order.fulfillment_mode = "platform"
    order.delivery_status = delivery_status
    order.save(update_fields=["fulfillment_mode", "delivery_status"])
    trip_status = (
        Trip.Status.PICKED_UP
        if delivery_status == "picked_up"
        else Trip.Status.ASSIGNED
        if delivery_status == "assigned"
        else Trip.Status.UNASSIGNED
    )
    trip = Trip.objects.create(order=order, status=trip_status)
    return order, trip


def _zone_payload(grant_id, restaurant_id, **overrides):
    base = {
        "grant_id": grant_id,
        "restaurant_id": str(restaurant_id),
        "name": "City centre",
        "priority": 10,
        "enabled": True,
        "south": "31.900000",
        "north": "32.100000",
        "west": "35.100000",
        "east": "35.300000",
        "options": {
            "platform": {
                "enabled": True,
                "fee": "9.50",
                "minimum_subtotal": "30.00",
                "currency": "ILS",
            },
            "merchant": {"enabled": False, "fee": "", "minimum_subtotal": "", "currency": "ILS"},
        },
    }
    base.update(overrides)
    return base


def test_dispatch_auth_mfa_scope_query_and_method_guards(settings):
    ops, ops_user, ops_grant = _platform_cookie_client("ops-d@example.test", operations=True)
    support, _, _ = _platform_cookie_client("sup-d@example.test", support=True)
    finance, _, _ = _platform_cookie_client("fin-d@example.test", finance=True)

    anon = Client()
    _check_response(anon.get(DISPATCH_URL), "/staff/dispatch", "get", 401, require_headers=False)
    _check_response(
        ops.get(DISPATCH_URL, HTTP_X_IDENTITY_ID=str(ops_user.pk + 1)),
        "/staff/dispatch",
        "get",
        401,
        require_headers=False,
    )
    for denied in (
        support,
        finance,
        _session_client(ops_user, ops_grant, mfa_verified=False),
        _session_client(ops_user, ops_grant, native=True),
    ):
        _check_response(denied.get(DISPATCH_URL), "/staff/dispatch", "get", 403, require_headers=False)

    _check_response(ops.delete(DISPATCH_URL), "/staff/dispatch", "get", 405, require_headers=False)
    _check_response(
        ops.get(DISPATCH_URL, {"unknown": "1"}), "/staff/dispatch", "get", 400
    )
    _check_response(
        ops.get(DISPATCH_URL, {"status": "bad"}), "/staff/dispatch", "get", 400
    )
    _check_response(
        ops.get(f"{DISPATCH_URL}?status=ready&status=assigned"),
        "/staff/dispatch",
        "get",
        400,
    )

    settings.PLATFORM_DRIVERS_ENABLED = False
    denied_disabled = _check_response(
        ops.get(DISPATCH_URL), "/staff/dispatch", "get", 403, require_headers=False
    )
    assert denied_disabled["error"] == "dispatch_disabled"


def test_dispatch_reads_filters_in_progress_privacy_and_actions_with_csrf():
    restaurant = _make_restaurant("dispatch-rest")
    customer = _make_user("private-cust@example.test")
    order, trip = _make_platform_trip(restaurant, customer, order_status="ready")
    _, active_trip = _make_platform_trip(
        restaurant, customer, order_status="out_for_delivery", delivery_status="picked_up"
    )
    merchant_order = _make_order(customer, restaurant, order_status="ready")
    Trip.objects.create(order=merchant_order)

    driver_ok = _make_driver("drv-ok@example.test", name="Tariq")
    driver_off = _make_driver("drv-off@example.test", available=False, name="Off")
    driver_merchant = _make_driver("drv-m@example.test", restaurant=restaurant, name="Merc")
    active_offer = active_trip.offers.create(
        driver=driver_ok,
        grant_revision=driver_ok.grant.revision,
        offered_by=customer,
        status=TripOffer.Status.ASSIGNED,
        expires_at=timezone.now() + timedelta(minutes=2),
    )

    ops, ops_user, ops_grant = _platform_cookie_client("ops-act@example.test", operations=True)
    csrf_ops = _session_client(ops_user, ops_grant, enforce_csrf=True)

    payload = _check_response(ops.get(DISPATCH_URL), "/staff/dispatch", "get", 200)
    raw = json.dumps(payload)
    assert "private-cust@example.test" not in raw
    assert "12 Market St" not in raw
    assert [t["reference"] for t in payload["trips"]] == [order.reference]
    assert [t["id"] for t in payload["in_progress"]] == [str(active_trip.pk)]
    assert payload["in_progress"][0]["offer_id"] == str(active_offer.pk)
    assert [d["id"] for d in payload["drivers"]] == [driver_ok.pk]

    filtered = _check_response(
        ops.get(DISPATCH_URL, {"status": "ready", "q": order.reference[:4]}),
        "/staff/dispatch",
        "get",
        200,
    )
    assert len(filtered["trips"]) == 1

    # CSRF enforced on POST
    _check_response(
        _post_json(
            csrf_ops,
            DISPATCH_URL,
            {"grant_id": ops_grant.pk, "trip_id": str(trip.pk), "action": "offer", "driver_id": driver_ok.pk},
        ),
        "/staff/dispatch",
        "post",
        403,
        require_headers=False,
    )
    token = _csrf_token(csrf_ops)

    # Reject unavailable/merchant drivers and bad types
    for bad_driver in (driver_off.pk, driver_merchant.pk):
        res = _post_json(
            csrf_ops,
            DISPATCH_URL,
            {"grant_id": ops_grant.pk, "trip_id": str(trip.pk), "action": "offer", "driver_id": bad_driver},
            csrf_token=token,
        )
        _check_response(res, "/staff/dispatch", "post", 409)
    _check_response(
        _post_json(
            csrf_ops,
            DISPATCH_URL,
            {"grant_id": ops_grant.pk, "trip_id": str(trip.pk), "action": "offer", "driver_id": True},
            csrf_token=token,
        ),
        "/staff/dispatch",
        "post",
        400,
    )

    # Offer -> withdraw -> offer -> assign -> release
    offered = _check_response(
        _post_json(
            csrf_ops,
            DISPATCH_URL,
            {"grant_id": ops_grant.pk, "trip_id": str(trip.pk), "action": "offer", "driver_id": driver_ok.pk},
            csrf_token=token,
        ),
        "/staff/dispatch",
        "post",
        200,
    )
    offer_id = offered["trip"]["offers"][0]["id"]
    withdrawn = _check_response(
        _post_json(
            csrf_ops,
            DISPATCH_URL,
            {"grant_id": ops_grant.pk, "trip_id": str(trip.pk), "action": "withdraw", "offer_id": offer_id},
            csrf_token=token,
        ),
        "/staff/dispatch",
        "post",
        200,
    )
    assert withdrawn["trip"]["offers"] == []

    # Simulate assigned trip then release
    assigned_offer = trip.offers.create(
        driver=driver_ok,
        grant_revision=driver_ok.grant.revision,
        offered_by=ops_user,
        status=TripOffer.Status.ASSIGNED,
        expires_at=timezone.now() + timedelta(minutes=2),
    )
    trip.status = Trip.Status.ASSIGNED
    trip.save(update_fields=["status"])
    order.delivery_status = "assigned"
    order.save(update_fields=["delivery_status"])

    released = _check_response(
        _post_json(
            csrf_ops,
            DISPATCH_URL,
            {"grant_id": ops_grant.pk, "trip_id": str(trip.pk), "action": "release", "offer_id": str(assigned_offer.pk)},
            csrf_token=token,
        ),
        "/staff/dispatch",
        "post",
        200,
    )
    assert released["trip"]["trip_status"] == "unassigned"
    order.refresh_from_db()
    trip.refresh_from_db()
    assert order.delivery_status == "pending" and trip.status == Trip.Status.UNASSIGNED


@pytest.mark.django_db(transaction=True)
def test_two_operators_racing_offer_yields_single_authoritative_record():
    restaurant = _make_restaurant("race-rest")
    customer = _make_user("race-cust@example.test")
    _, trip = _make_platform_trip(restaurant, customer, order_status="ready")
    driver = _make_driver("race-drv@example.test", name="Racer")
    ops1, _, grant1 = _platform_cookie_client("race-ops1@example.test", operations=True)
    ops2, _, grant2 = _platform_cookie_client("race-ops2@example.test", operations=True)
    barrier = Barrier(2, timeout=10)

    def attempt(client, grant_id):
        try:
            barrier.wait()
            return _post_json(
                client,
                DISPATCH_URL,
                {
                    "grant_id": grant_id,
                    "trip_id": str(trip.pk),
                    "action": "offer",
                    "driver_id": driver.pk,
                },
            ).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        codes = list(pool.map(attempt, (ops1, ops2), (grant1.pk, grant2.pk)))

    assert sorted(codes) == [200, 409]
    assert TripOffer.objects.filter(trip=trip, status=TripOffer.Status.OFFERED).count() == 1


def test_delivery_zones_contract_optimistic_conflict_audit_and_legacy_fallback(settings):
    settings.PLATFORM_DRIVERS_ENABLED = False
    restaurant = _make_restaurant("zones-rest")
    other = _make_restaurant("zones-other")
    ops, ops_user, ops_grant = _platform_cookie_client("ops-z@example.test", operations=True)
    support, _, _ = _platform_cookie_client("sup-z@example.test", support=True)
    csrf_ops = _session_client(ops_user, ops_grant, enforce_csrf=True)

    _check_response(Client().get(ZONES_URL), "/staff/delivery-zones", "get", 401, require_headers=False)
    _check_response(support.get(ZONES_URL), "/staff/delivery-zones", "get", 403, require_headers=False)
    _check_response(
        ops.get(ZONES_URL, {"restaurant_id": "not-a-uuid"}),
        "/staff/delivery-zones",
        "get",
        404,
    )

    directory = _check_response(ops.get(ZONES_URL), "/staff/delivery-zones", "get", 200)
    assert directory["restaurant"] is None
    assert any(r["id"] == str(restaurant.pk) for r in directory["restaurants"])

    # CSRF enforced
    _check_response(
        _post_json(csrf_ops, ZONES_URL, _zone_payload(ops_grant.pk, restaurant.pk)),
        "/staff/delivery-zones",
        "post",
        403,
        require_headers=False,
    )
    token = _csrf_token(csrf_ops)

    created = _check_response(
        _post_json(csrf_ops, ZONES_URL, _zone_payload(ops_grant.pk, restaurant.pk), csrf_token=token),
        "/staff/delivery-zones",
        "post",
        200,
    )
    zone_id = created["zone"]["id"]
    assert created["zone"]["revision"] == 1
    assert created["zone"]["options"]["platform"]["fee"] == "9.50"

    # Duplicate priority -> 409
    dup = _check_response(
        _post_json(
            csrf_ops,
            ZONES_URL,
            _zone_payload(ops_grant.pk, restaurant.pk, name="Overlap"),
            csrf_token=token,
        ),
        "/staff/delivery-zones",
        "post",
        409,
    )
    assert dup["error"] == "duplicate_priority"

    # Update + stale conflict
    updated = _check_response(
        _post_json(
            csrf_ops,
            ZONES_URL,
            _zone_payload(ops_grant.pk, restaurant.pk, zone_id=zone_id, revision=1, name="Central"),
            csrf_token=token,
        ),
        "/staff/delivery-zones",
        "post",
        200,
    )
    assert updated["zone"]["revision"] == 2
    stale = _check_response(
        _post_json(
            csrf_ops,
            ZONES_URL,
            _zone_payload(ops_grant.pk, restaurant.pk, zone_id=zone_id, revision=1, name="Stale"),
            csrf_token=token,
        ),
        "/staff/delivery-zones",
        "post",
        409,
    )
    assert stale["error"] == "zone_changed"

    # Foreign zone_id rejected
    _check_response(
        _post_json(
            csrf_ops,
            ZONES_URL,
            _zone_payload(ops_grant.pk, other.pk, zone_id=zone_id, revision=2),
            csrf_token=token,
        ),
        "/staff/delivery-zones",
        "post",
        404,
    )

    assert OperatorEvent.objects.filter(action="delivery_zone", restaurant_id=restaurant.pk).count() == 2
    assert DeliveryZone.objects.filter(restaurant=restaurant, name="Central").exists()

    # Legacy HTML consoles redirect to Next.js after authorization.
    settings.PLATFORM_DRIVERS_ENABLED = True
    legacy_dispatch = ops.get(LEGACY_DISPATCH_URL)
    assert legacy_dispatch.status_code == 302
    assert legacy_dispatch["Location"] == "/admin/delivery"
    assert "no-store" in legacy_dispatch["Cache-Control"]
    legacy_delivery = ops.get(LEGACY_DELIVERY_URL, {"restaurant_id": str(restaurant.pk)})
    assert legacy_delivery.status_code == 302
    assert legacy_delivery["Location"] == f"/admin/delivery?restaurant_id={restaurant.pk}"
    assert "no-store" in legacy_delivery["Cache-Control"]
