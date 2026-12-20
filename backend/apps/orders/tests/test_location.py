from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch

import pytest
from django.db import connections
from django.test import Client
from django.utils import timezone

from apps.accounts.tests.test_addresses import post
from apps.orders.tests import test_delivery, test_delivery_cases
from apps.orders.tests.test_delivery import deliver
from apps.orders.tests.test_delivery_cases import report, resolve
from apps.orders.tests.test_expiry_and_console import CUSTOMER_ORDERS_URL, _make_user
from apps.orders.tests.test_offers import driver, inbox
from apps.orders.tests.test_pickup import collect

pytestmark = pytest.mark.django_db
dispatch = test_delivery.dispatch
assigned = test_delivery.assigned
ready = test_delivery.ready
receipt = test_delivery.receipt
picked_up = test_delivery.picked_up
ops = test_delivery_cases.ops


def share(device, key, **updates):
    rider, client = device
    data = {
        "grant_id": rider.grant_id,
        "offer_id": key,
        "attempt": 1,
        "latitude": 31.52,
        "longitude": 34.45,
        "recorded_at": timezone.now().isoformat(),
    }
    return post(client, "/api/v1/delivery/location", **(data | updates))


def test_driver_navigation_only_during_delivery(assigned, ready, receipt):
    device, _ = assigned
    assert "destination" not in inbox(device)[0]
    assert share(*assigned).status_code == 409
    before_pickup = timezone.now().isoformat()
    assert collect(*assigned, ready[2]).status_code == 200
    assert share(*assigned, recorded_at=before_pickup).status_code == 409
    assert inbox(device)[0]["destination"] == {
        "address": "12 Market St",
        "instructions": "",
        "latitude": "31.520000",
        "longitude": "34.450000",
    }
    assert deliver(*assigned, receipt()["delivery_code"], cash_collected="35").status_code == 200
    assert not inbox(device)


def test_only_current_confirmation_reaches_customer(assigned, picked_up, receipt):
    assert "driver_location" not in receipt()
    recorded_at = timezone.now().isoformat()
    response = share(*assigned, recorded_at=recorded_at)
    assert response.status_code == 200
    assert receipt()["driver_location"] == {
        "latitude": 31.52,
        "longitude": 34.45,
        "recorded_at": recorded_at,
    }
    assert deliver(*assigned, picked_up, cash_collected="35").status_code == 200
    assert share(*assigned).status_code == 404
    assert "driver_location" not in receipt()


def test_stale_and_replayed_readings_never_replace_fresh_location(assigned, picked_up, receipt):
    now = timezone.now()
    assert share(*assigned, recorded_at=now.isoformat()).status_code == 200
    for seconds in (-70, -1, 0, 20):
        timestamp = (now + timedelta(seconds=seconds)).isoformat()
        response = share(*assigned, latitude=10, recorded_at=timestamp)
        assert response.status_code == 409
        assert response.json()["error"] == "stale_location"
    assert receipt()["driver_location"]["latitude"] == 31.52
    assert share(*assigned, latitude=32.0).status_code == 200
    assert receipt()["driver_location"]["latitude"] == 32.0
    with patch("django.utils.timezone.now", return_value=now + timedelta(seconds=65)):
        order = receipt()
        assert order["order_status"] == "out_for_delivery"
        assert "driver_location" not in order


def test_reject_invalid_location(assigned, picked_up, receipt):
    for invalid in [
        {"latitude": True},
        {"latitude": -91},
        {"longitude": 181},
        {"longitude": "34.45"},
        {"attempt": True},
        {"recorded_at": "2026-02-31T12:00:00Z"},
        {"recorded_at": None},
        {"recorded_at": "2026-01-01T12:00:00"},
        {"customer": "other"},
    ]:
        assert share(*assigned, **invalid).status_code == 400
    assert "driver_location" not in receipt()


def test_only_current_participants_have_access(dispatch, assigned, picked_up, receipt, settings):
    trip, _, _ = dispatch
    other = driver(trip.order.restaurant, "other")
    assert share(other, assigned[1]).status_code == 404
    assert not inbox(other)
    assert share(*assigned).status_code == 200
    customer = Client()
    user = _make_user("stranger@example.test")
    user.grants.create(role="customer")
    login = post(customer, "/api/v1/auth/login", email=user.email, password="secret password")
    assert login.status_code == 200
    assert customer.get(f"{CUSTOMER_ORDERS_URL}/{trip.order_id}").status_code == 404
    settings.MERCHANT_DRIVERS_ENABLED = False
    assert "driver_location" not in receipt()
    assert share(*assigned).status_code == 409
    settings.MERCHANT_DRIVERS_ENABLED = True
    rider, _ = assigned[0]
    rider.grant.revision += 1
    rider.grant.save()
    assert not inbox(assigned[0])
    assert share(*assigned).status_code == 404
    assert "driver_location" not in receipt()


@pytest.mark.parametrize("decision", ["retry", "fail", "cancel"])
def test_review_revokes_position_until_new_fix(assigned, picked_up, receipt, ops, decision):
    assert share(*assigned).status_code == 200
    case_id = report(*assigned).json()["case_id"]
    assert "destination" not in inbox(assigned[0])[0]
    assert "driver_location" not in receipt()
    assert share(*assigned).status_code == 409
    assert resolve(ops, case_id, decision).status_code == 200
    assert "driver_location" not in receipt()
    if decision == "retry":
        assert share(*assigned).status_code == 409
        assert share(*assigned, attempt=2).status_code == 200
        assert "driver_location" in receipt()
    else:
        assert share(*assigned).status_code == 404
        assert not inbox(assigned[0])


@pytest.mark.django_db(transaction=True)
def test_upload_racing_delivery_cannot_restore_location(assigned, picked_up, receipt):
    device, key = assigned
    rider, client = device
    second = rider, Client(**client.defaults)
    barrier = Barrier(2, timeout=10)

    def act(action):
        try:
            barrier.wait()
            return action().status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        upload = pool.submit(act, lambda: share(second, key))
        complete = pool.submit(act, lambda: deliver(*assigned, picked_up, cash_collected="35"))
        assert complete.result() == 200
        assert upload.result() in (200, 404, 409)
    assert "driver_location" not in receipt()
    assert share(*assigned).status_code == 404
