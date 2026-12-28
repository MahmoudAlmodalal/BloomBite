from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from django.core.management import call_command
from django.db import connections
from django.test import Client
from django.utils import timezone

from apps.accounts.tests.test_addresses import post
from apps.delivery.models import Driver
from apps.orders.models import Trip, TripOffer
from apps.orders.tests.test_dispatch import MERCHANT, PLATFORM, workspace
from apps.orders.tests.test_expiry_and_console import (
    ORDER_ACTIONS_URL,
    _make_order,
    _make_restaurant,
    _make_user,
    _platform_cookie_client,
)

pytestmark = pytest.mark.django_db


@pytest.fixture
def dispatch(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    settings.PLATFORM_DRIVERS_ENABLED = settings.MERCHANT_DRIVERS_ENABLED = True
    restaurant = _make_restaurant()
    order = _make_order(_make_user("customer@example.test"), restaurant, order_status="accepted")
    trip = Trip.objects.create(order=order)
    manager, grant = workspace(restaurant, "manager")
    return trip, manager, {"grant_id": grant, "trip_id": str(trip.pk)}


def driver(restaurant, name="one"):
    user = _make_user(f"{name}@example.test")
    user.name = name
    user.save()
    grant = user.grants.create(role="driver")
    rider = Driver.objects.create(grant=grant, approved=True, available=True, restaurant=restaurant)
    token = post(
        Client(),
        "/api/v1/auth/native-login",
        email=user.email,
        password="secret password",
        workspace="driver",
    ).json()["token"]
    return rider, Client(HTTP_AUTHORIZATION=f"Bearer {token}")


def inbox(device):
    rider, client = device
    return client.get("/api/v1/delivery/driver", {"grant_id": rider.grant_id}).json()["trips"]


def answer(device, offer_id, action="accept"):
    rider, client = device
    return post(
        client, "/api/v1/delivery/offers", offer_id=offer_id, grant_id=rider.grant_id, action=action
    )


def offer(dispatch, device):
    trip, manager, scope = dispatch
    rider, _ = device
    assert post(manager, MERCHANT, **scope, action="offer", driver_id=rider.pk).status_code == 200
    result = inbox(device)
    assert len(result) == 1 and result[0]["reference"] == trip.order.reference
    assert "12 Market St" not in str(result)
    return result[0]["offer_id"]


@pytest.mark.django_db(transaction=True)
def test_concurrent_http_accepts_have_one_winner(dispatch):
    trip, _, _ = dispatch
    devices = [driver(trip.order.restaurant, name) for name in ("one", "two")]
    offers = [offer(dispatch, device) for device in devices]
    barrier = Barrier(2, timeout=10)

    def claim(index):
        try:
            barrier.wait()
            return answer(devices[index], offers[index]).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        codes = list(pool.map(claim, range(2)))
    assert sorted(codes) == [200, 409]
    trip.refresh_from_db()
    assert trip.status == trip.order.delivery_status == "assigned"
    assert trip.offers.get(status="assigned").driver == devices[codes.index(200)][0]
    assert trip.offers.get(status="withdrawn").ended_at
    assert not inbox(devices[codes.index(409)])


def test_scoped_offers_and_live_eligibility(dispatch, settings):
    trip, manager, scope = dispatch
    own = driver(trip.order.restaurant)
    other_restaurant = _make_restaurant("other")
    other, other_grant = workspace(other_restaurant, "manager")
    assert (
        post(
            other,
            MERCHANT,
            trip_id=str(trip.pk),
            grant_id=other_grant,
            action="offer",
            driver_id=own[0].pk,
        ).status_code
        == 404
    )
    outsiders = [driver(None, "platform"), driver(other_restaurant, "other")]
    for outsider in outsiders:
        assert (
            post(manager, MERCHANT, **scope, action="offer", driver_id=outsider[0].pk).status_code
            == 409
        )
    rider, _ = own
    rider.available = False
    rider.save()
    assert post(manager, MERCHANT, **scope, action="offer", driver_id=rider.pk).status_code == 409
    rider.available = True
    rider.save()
    key = offer(dispatch, own)
    for outsider in outsiders:
        assert answer(outsider, key).status_code == 404
        assert not inbox(outsider)
    settings.MERCHANT_DRIVERS_ENABLED = False
    assert answer(own, key).status_code == 409
    settings.MERCHANT_DRIVERS_ENABLED = True
    rider.available = False
    rider.save()
    assert answer(own, key).status_code == 409
    rider.available = True
    rider.restaurant = None
    rider.save()
    assert not inbox(own)
    assert answer(own, key).status_code == 409
    assert not TripOffer.objects.filter(status="assigned").exists()


def test_decline_expiry_and_withdraw_return_to_queue(dispatch):
    trip, manager, scope = dispatch
    device = driver(trip.order.restaurant)
    for outcome in ("declined", "expired", "withdrawn"):
        key = offer(dispatch, device)
        if outcome == "declined":
            assert answer(device, key, "decline").status_code == 200
        elif outcome == "expired":
            trip.offers.filter(pk=key).update(expires_at=timezone.now())
        else:
            assert (
                post(manager, MERCHANT, **scope, action="withdraw", offer_id=key).status_code == 200
            )
        assert answer(device, key).status_code == 409
        assert not inbox(device)
        ended = trip.offers.get(pk=key)
        assert ended.status == outcome and ended.ended_at
        queue = manager.get(MERCHANT, {"grant_id": scope["grant_id"]}).json()
        assert "offers" not in queue["trips"][0]


def test_reassignment_and_cancellation_revoke_access(dispatch):
    trip, manager, scope = dispatch
    first = driver(trip.order.restaurant)
    second = driver(trip.order.restaurant, "two")
    key = offer(dispatch, first)
    assert answer(first, key).status_code == 200
    assert inbox(first)[0]["status"] == "assigned"
    change = dict(**scope, action="reassign", driver_id=second[0].pk, offer_id=key)
    assert post(manager, MERCHANT, **change).status_code == 200
    assert not inbox(first)
    assert answer(first, key).status_code == 409
    old = trip.offers.get(pk=key)
    assert old.status == "released" and old.accepted_at and old.ended_at
    new = inbox(second)[0]["offer_id"]
    assert answer(first, new).status_code == 404
    assert answer(second, new).status_code == 200
    assert post(manager, MERCHANT, **scope, action="release", offer_id=key).status_code == 409
    ops, _, grant = _platform_cookie_client("ops@example.test", operations=True)
    assert (
        ops.post(
            ORDER_ACTIONS_URL,
            {
                "grant_id": grant.pk,
                "action": "cancel",
                "order_id": str(trip.order_id),
                "reason": "Closed",
            },
            content_type="application/json",
        ).status_code
        == 200
    )
    assert not inbox(second)
    assert trip.offers.get(pk=new).status == "cancelled"
    assert answer(second, new).status_code == 404


def test_ready_platform_trip_and_pickup_boundary(dispatch):
    trip, _, scope = dispatch
    trip.order.fulfillment_mode = "platform"
    trip.order.order_status = "ready"
    trip.order.save()
    ops, _, grant = _platform_cookie_client("ops@example.test", operations=True)
    scope["grant_id"] = grant.pk
    first = driver(None)
    second = driver(None, "two")
    assert (
        ops.post(
            PLATFORM,
            {**scope, "action": "offer", "driver_id": first[0].pk},
            content_type="application/json",
        ).status_code
        == 200
    )
    assert ops.get(PLATFORM).json()["trips"][0]["offers"]
    key = inbox(first)[0]["offer_id"]
    assert answer(first, key).status_code == 200
    assert ops.get(PLATFORM).json()["trips"][0]["assignment"]
    trip.order.refresh_from_db()
    trip.order.delivery_status = "picked_up"
    trip.order.save()
    assert (
        ops.post(
            PLATFORM,
            {**scope, "action": "reassign", "offer_id": key, "driver_id": second[0].pk},
            content_type="application/json",
        ).status_code
        == 404
    )
    assert trip.offers.get().status == "assigned"


def test_scheduled_expiry_and_assignment_release(dispatch):
    trip, manager, scope = dispatch
    device = driver(trip.order.restaurant)
    expired = offer(dispatch, device)
    trip.offers.filter(pk=expired).update(expires_at=timezone.now())
    call_command("expire_orders")
    assert trip.offers.get(pk=expired).status == "expired"

    key = offer(dispatch, device)
    assert answer(device, key).status_code == 200
    assert post(manager, MERCHANT, **scope, action="release", offer_id=key).status_code == 200
    trip.refresh_from_db()
    assert trip.status == "unassigned" and trip.order.delivery_status == "pending"
    assert not inbox(device)
    replacement = offer(dispatch, device)
    assert answer(device, key).status_code == 409
    assert answer(device, replacement).status_code == 200
