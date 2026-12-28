from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import patch

import pytest
from django.db import connections
from django.test import Client
from django.utils import timezone

from apps.accounts.tests.test_addresses import post
from apps.orders.models import OrderEvent
from apps.orders.tests import test_offers
from apps.orders.tests.test_dispatch import MERCHANT, PLATFORM, workspace
from apps.orders.tests.test_expiry_and_console import (
    CUSTOMER_ORDERS_URL,
    KITCHEN_ORDERS_URL,
    ORDER_ACTIONS_URL,
    _platform_cookie_client,
)
from apps.orders.tests.test_offers import answer, driver, inbox, offer

pytestmark = pytest.mark.django_db
dispatch = test_offers.dispatch
PICKUP = "/api/v1/delivery/pickup"


def collect(device, key, code):
    rider, client = device
    return post(client, PICKUP, grant_id=rider.grant_id, offer_id=key, code=code)


def queue(kitchen, grant):
    return kitchen.get(KITCHEN_ORDERS_URL, {"grant_id": grant}).json()["orders"][0]


@pytest.fixture
def assigned(dispatch):
    trip, _, _ = dispatch
    trip.pickup_address = "42 Olive Street"
    trip.save()
    device = driver(trip.order.restaurant)
    key = offer(dispatch, device)
    assert "pickup_address" not in inbox(device)[0]
    assert answer(device, key).status_code == 200
    assert inbox(device)[0]["pickup_address"] == trip.pickup_address
    assert "pickup_code" not in inbox(device)[0]
    return device, key


@pytest.fixture
def ready(dispatch, assigned):
    trip, _, _ = dispatch
    kitchen, grant = workspace(trip.order.restaurant, "kitchen")
    url = f"{KITCHEN_ORDERS_URL}/{trip.order_id}/stage"
    assert "pickup_code" not in post(kitchen, url, grant_id=grant, status="preparing").json()
    result = post(kitchen, url, grant_id=grant, status="ready").json()
    code = result["pickup_code"]
    assert len(code) == 6 and queue(kitchen, grant)["pickup_code"] == code
    return kitchen, grant, code


def test_lost_response_replay_and_separate_views(dispatch, assigned, ready):
    trip, manager, scope = dispatch
    kitchen, grant, code = ready
    device, key = assigned
    user = trip.order.customer
    user.grants.create(role="customer")
    customer = Client()
    assert (
        post(
            customer, "/api/v1/auth/login", email=user.email, password="secret password"
        ).status_code
        == 200
    )
    url = f"{CUSTOMER_ORDERS_URL}/{trip.order_id}"
    receipt = customer.get(url).json()
    assert "pickup_code" not in receipt and "pickup_address" not in receipt
    assert receipt["order_status"] == "ready"

    assert collect(device, key, code).status_code == 200
    retry = collect(device, key, code)
    assert retry.status_code == 200
    assert retry.json() == {"status": "picked_up", "order_status": "out_for_delivery"}
    assert inbox(device)[0]["status"] == "picked_up"
    assert "pickup_address" not in inbox(device)[0]
    assert manager.get(MERCHANT, {"grant_id": scope["grant_id"]}).json()["trips"] == []
    for view in (queue(kitchen, grant), customer.get(url).json()):
        assert view["order_status"] == "out_for_delivery" and view["delivery_status"] == "picked_up"
        assert "pickup_code" not in view
        (event,) = [item for item in view["timeline"] if item["event_type"] == "picked_up"]
        assert event["from_status"] == "ready" and event["to_status"] == "out_for_delivery"
        assert event["actor_role"] == "driver" and event["metadata"] == {}
    assert trip.order.events.get(event_type="picked_up").actor == device[0].grant.user


def test_premature_and_unassigned(dispatch, assigned):
    trip, _, _ = dispatch
    device, key = assigned
    assert collect(device, key, "123456").status_code == 409
    assert collect(driver(trip.order.restaurant, "other"), key, "123456").status_code == 404
    assert not trip.order.events.filter(event_type="picked_up").exists()


def test_invalid_confirmation_throttle_and_live_scope(dispatch, assigned, ready, settings):
    trip, _, _ = dispatch
    device, key = assigned
    _, _, code = ready
    for bad in (None, 123456, "12345", "1234567", [], "１２３４５６"):
        assert collect(device, key, bad).status_code == 400
    wrong = f"{(int(code) + 1) % 1_000_000:06d}"
    for _ in range(5):
        assert collect(device, key, wrong).json()["error"] == "invalid_pickup_code"
    assert collect(device, key, code).status_code == 429
    trip.offers.update(pickup_retry_at=timezone.now())
    settings.MERCHANT_DRIVERS_ENABLED = False
    assert collect(device, key, code).status_code == 409
    settings.MERCHANT_DRIVERS_ENABLED = True
    rider, _ = device
    rider.restaurant = None
    rider.save()
    assert collect(device, key, code).status_code == 409
    trip.refresh_from_db()
    assert trip.order.order_status == "ready" and trip.status == "assigned"


def test_timeline_failure_rolls_back_handoff(dispatch, assigned, ready):
    trip, _, _ = dispatch
    with (
        patch.object(OrderEvent, "save", side_effect=RuntimeError("timeline unavailable")),
        pytest.raises(RuntimeError, match="timeline unavailable"),
    ):
        collect(*assigned, ready[2])
    trip.refresh_from_db()
    assert trip.status == trip.order.delivery_status == "assigned"
    assert trip.order.order_status == "ready"
    assert collect(*assigned, ready[2]).status_code == 200


def test_replacement_only_can_collect(dispatch, assigned, ready):
    trip, manager, scope = dispatch
    kitchen, grant, code = ready
    replacement = driver(trip.order.restaurant, "replacement")
    assert (
        post(
            manager,
            MERCHANT,
            **scope,
            action="reassign",
            offer_id=assigned[1],
            driver_id=replacement[0].pk,
        ).status_code
        == 200
    )
    assert "pickup_code" not in queue(kitchen, grant)
    key = inbox(replacement)[0]["offer_id"]
    assert answer(replacement, key).status_code == 200
    new_code = queue(kitchen, grant)["pickup_code"]
    assert collect(*assigned, code).status_code == 404
    assert collect(assigned[0], key, new_code).status_code == 404
    assert collect(replacement, key, new_code).status_code == 200


@pytest.mark.parametrize("after_pickup", [False, True])
def test_operations_cancellation_revokes_pickup(dispatch, assigned, ready, after_pickup):
    trip, _, _ = dispatch
    ops, _, grant = _platform_cookie_client("ops@example.test", operations=True)
    data = {
        "grant_id": grant.pk,
        "action": "cancel",
        "order_id": str(trip.order_id),
        "reason": "Kitchen reported a problem",
    }
    if after_pickup:
        assert collect(*assigned, ready[2]).status_code == 200
        assert ops.post(ORDER_ACTIONS_URL, data, content_type="application/json").status_code == 409
        data["after_pickup"] = "yes"
    assert ops.post(ORDER_ACTIONS_URL, data, content_type="application/json").status_code == 200
    assert collect(*assigned, ready[2]).status_code == 404
    assert not inbox(assigned[0])
    trip.refresh_from_db()
    assert trip.status == trip.order.order_status == trip.order.delivery_status == "cancelled"
    assert trip.order.events.filter(event_type="picked_up").count() == int(after_pickup)


def test_platform_pickup_after_ending_availability(dispatch):
    trip, _, scope = dispatch
    order = trip.order
    order.fulfillment_mode = "platform"
    order.order_status = "ready"
    order.save()
    ops, _, grant = _platform_cookie_client("ops@example.test", operations=True)
    device = driver(None)
    rider, _ = device
    scope.update(grant_id=grant.pk, action="offer", driver_id=rider.pk)
    assert ops.post(PLATFORM, scope, content_type="application/json").status_code == 200
    key = inbox(device)[0]["offer_id"]
    assert answer(device, key).status_code == 200
    rider.available = False
    rider.save()
    code = queue(*workspace(order.restaurant, "kitchen"))["pickup_code"]
    assert collect(device, key, code).status_code == 200


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("change", ["cancel", "reassign", "duplicate"])
def test_pickup_race(dispatch, assigned, ready, change):
    trip, manager, scope = dispatch
    device, key = assigned
    code = ready[2]
    ops, _, grant = _platform_cookie_client("ops@example.test", operations=True)
    replacement = driver(trip.order.restaurant, "replacement")
    cancel = {
        "grant_id": grant.pk,
        "action": "cancel",
        "order_id": str(trip.order_id),
        "reason": "Closed",
    }
    barrier = Barrier(2, timeout=10)

    def race(action):
        try:
            barrier.wait()
            if action == "cancel":
                return ops.post(
                    ORDER_ACTIONS_URL, cancel, content_type="application/json"
                ).status_code
            if action == "reassign":
                return post(
                    manager,
                    MERCHANT,
                    **scope,
                    action=action,
                    driver_id=replacement[0].pk,
                    offer_id=key,
                ).status_code
            return collect(device, key, code).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        pickup, competing = pool.map(race, ["pickup", change])

    trip.refresh_from_db()
    events = trip.order.events.filter(event_type="picked_up")
    if change == "duplicate" or pickup == 200:
        assert 200 in (pickup, competing)
        assert competing in ((200, 409) if change == "duplicate" else (404, 409))
        assert events.count() == 1
        assert trip.status == trip.order.delivery_status == "picked_up"
        assert trip.order.order_status == "out_for_delivery"
        assert collect(device, key, code).status_code == 200
        assert ops.post(ORDER_ACTIONS_URL, cancel, content_type="application/json").status_code == 409
    else:
        assert pickup in (404, 409) and competing == 200
        assert not events.exists()
        assert trip.status == ("cancelled" if change == "cancel" else "unassigned")
        assert collect(device, key, code).status_code == 404
