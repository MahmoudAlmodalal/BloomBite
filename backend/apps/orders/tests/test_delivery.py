from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from threading import Barrier
from unittest.mock import patch

import pytest
from django.db import connections
from django.test import Client

from apps.accounts.models import OperatorEvent
from apps.accounts.tests.test_addresses import post
from apps.orders.models import DeliveryProof, OrderEvent
from apps.orders.tests import test_pickup
from apps.orders.tests.test_expiry_and_console import (
    CUSTOMER_ORDERS_URL,
    ORDER_ACTIONS_URL,
    _platform_cookie_client,
)
from apps.orders.tests.test_offers import driver, inbox
from apps.orders.tests.test_pickup import collect, queue

pytestmark = pytest.mark.django_db
dispatch = test_pickup.dispatch
assigned = test_pickup.assigned
ready = test_pickup.ready


def deliver(device, key, code, **data):
    rider, client = device
    return post(
        client,
        "/api/v1/delivery/complete",
        grant_id=rider.grant_id,
        offer_id=key,
        code=code,
        **data,
    )


@pytest.fixture
def receipt(dispatch):
    trip, _, _ = dispatch
    user = trip.order.customer
    user.grants.create(role="customer")
    customer = Client()
    assert (
        post(
            customer, "/api/v1/auth/login", email=user.email, password="secret password"
        ).status_code
        == 200
    )
    return lambda: customer.get(f"{CUSTOMER_ORDERS_URL}/{trip.order_id}").json()


@pytest.fixture
def picked_up(assigned, ready, receipt):
    assert "delivery_code" not in receipt()
    assert collect(*assigned, ready[2]).status_code == 200
    assert "delivery_code" not in queue(*ready[:2])
    assert "delivery_code" not in inbox(assigned[0])[0]
    return receipt()["delivery_code"]


def assert_completed(trip, device, key, amount):
    trip.refresh_from_db()
    assert trip.status == trip.order.order_status == trip.order.delivery_status == "delivered"
    assert trip.order.payment_status == "paid"
    assert not inbox(device)
    offer = trip.offers.get(pk=key)
    assert offer.status == "completed" and offer.ended_at
    proof = DeliveryProof.objects.get(trip=trip)
    assert proof.offer == offer and len(proof.code_digest) == 64
    assert proof.cash_collected == amount and proof.currency == trip.order.currency
    event = trip.order.events.get(event_type="delivered")
    assert event.actor == device[0].grant.user and event.actor_role == "driver"
    assert event.from_status == "out_for_delivery" and event.to_status == "delivered"
    assert event.metadata == {}


def test_lost_cash_response_and_access_revocation(dispatch, assigned, picked_up, receipt, ready):
    trip, _, _ = dispatch
    row = inbox(assigned[0])[0]
    assert row["cash_due"] == "35.00" and row["currency"] == "ILS" and "prepaid" not in row
    for _ in range(2):
        response = deliver(*assigned, picked_up, cash_collected="35.00")
        assert response.status_code == 200
        assert response.json() == {"status": "delivered", "order_status": "delivered"}
    assert deliver(*assigned, picked_up, cash_collected="34.99").status_code == 409
    wrong = f"{(int(picked_up) + 1) % 1000000:06d}"
    assert deliver(*assigned, wrong, cash_collected="35.00").status_code == 409
    assert collect(*assigned, ready[2]).status_code == 404
    assert "delivery_code" not in receipt()
    assert receipt()["timeline"][-1]["event_type"] == "delivered"
    assert_completed(trip, *assigned, Decimal("35.00"))


@pytest.mark.parametrize("method", ["electronic", "apple_pay"])
def test_prepaid_never_collects(dispatch, assigned, ready, receipt, method):
    trip, _, _ = dispatch
    trip.order.payment_method = method
    trip.order.payment_status = "paid"
    trip.order.save(update_fields=["payment_method", "payment_status"])
    assert collect(*assigned, ready[2]).status_code == 200
    code = receipt()["delivery_code"]
    row = inbox(assigned[0])[0]
    assert row["prepaid"] is True and "cash_due" not in row
    for cash in ("0.00", "35.00", None):
        assert deliver(*assigned, code, cash_collected=cash).status_code in (400, 409)
    assert not DeliveryProof.objects.exists()
    assert deliver(*assigned, code).status_code == 200
    assert deliver(*assigned, code).status_code == 200
    assert_completed(trip, *assigned, None)


def test_requires_pickup_current_driver_and_active_fleet(
    dispatch, assigned, ready, receipt, settings
):
    trip, _, _ = dispatch
    assert deliver(*assigned, "123456", cash_collected="35").status_code == 409
    assert collect(*assigned, ready[2]).status_code == 200
    code = receipt()["delivery_code"]
    other = driver(trip.order.restaurant, "other")
    assert deliver(other, assigned[1], code, cash_collected="35").status_code == 404
    settings.MERCHANT_DRIVERS_ENABLED = False
    assert deliver(*assigned, code, cash_collected="35").status_code == 409
    settings.MERCHANT_DRIVERS_ENABLED = True
    rider, _ = assigned[0]
    rider.approved = rider.available = False
    rider.save()
    assert deliver(*assigned, code, cash_collected="35").status_code == 409
    assert not DeliveryProof.objects.exists()


def test_invalid_proof_and_cash_cannot_advance_trip(dispatch, assigned, picked_up):
    trip, _, _ = dispatch
    assert deliver(*assigned, picked_up).status_code == 409
    for cash in [True, None, 35, "-35", "35.001", "NaN", "3.5e1", "35.01", "34.99"]:
        assert deliver(*assigned, picked_up, cash_collected=cash).status_code in (400, 409)
    assert deliver(*assigned, picked_up, cash_collected="20", reason="override").status_code == 400
    for code in [None, 123456, "12345", "１２３４５６"]:
        assert deliver(*assigned, code, cash_collected="35").status_code == 400
    wrong = f"{(int(picked_up) + 1) % 1000000:06d}"
    for _ in range(5):
        assert (
            deliver(*assigned, wrong, cash_collected="35").json()["error"]
            == "invalid_delivery_code"
        )
    assert deliver(*assigned, picked_up, cash_collected="35").status_code == 429
    trip.refresh_from_db()
    assert trip.status == trip.order.delivery_status == "picked_up"
    assert trip.order.order_status == "out_for_delivery" and trip.order.payment_status == "cash_due"
    assert not trip.order.events.filter(event_type="delivered").exists()
    assert not DeliveryProof.objects.exists()


def test_documented_operations_waiver_only(dispatch, assigned, picked_up):
    trip, _, _ = dispatch
    ops, actor, grant = _platform_cookie_client("ops@example.test", operations=True)
    support, _, other = _platform_cookie_client("help@example.test", support=True)
    data = {
        "grant_id": grant.pk,
        "action": "authorize_cash",
        "order_id": str(trip.order_id),
        "amount": "30.25",
        "reason": "Approved service adjustment",
    }
    assert (
        support.post(
            ORDER_ACTIONS_URL, dict(data, grant_id=other.pk), content_type="application/json"
        ).status_code
        == 403
    )
    assert (
        ops.post(
            ORDER_ACTIONS_URL, dict(data, reason=" "), content_type="application/json"
        ).status_code
        == 400
    )
    assert (
        ops.post(
            ORDER_ACTIONS_URL, dict(data, amount="36"), content_type="application/json"
        ).status_code
        == 400
    )
    assert ops.post(ORDER_ACTIONS_URL, data, content_type="application/json").status_code == 200
    assert ops.post(ORDER_ACTIONS_URL, data, content_type="application/json").status_code == 409
    assert (
        trip.cash_exception.authorized_by == actor and trip.cash_exception.reason == data["reason"]
    )
    assert OperatorEvent.objects.get(action="order_cash_exception").operator_id == actor.pk
    row = inbox(assigned[0])[0]
    assert row["cash_due"] == "30.25" and data["reason"] not in str(row)
    assert deliver(*assigned, picked_up, cash_collected="30").status_code == 409
    assert deliver(*assigned, picked_up, cash_collected="30.25").status_code == 200
    assert_completed(trip, *assigned, Decimal("30.25"))
    assert trip.order.total == Decimal("35.00")


def test_timeline_failure_rolls_back_proof_payment_and_access(dispatch, assigned, picked_up):
    trip, _, _ = dispatch
    with (
        patch.object(OrderEvent, "save", side_effect=RuntimeError("timeline unavailable")),
        pytest.raises(RuntimeError, match="timeline unavailable"),
    ):
        deliver(*assigned, picked_up, cash_collected="35")
    trip.refresh_from_db()
    assert not DeliveryProof.objects.exists()
    assert trip.status == "picked_up" and trip.order.payment_status == "cash_due"
    assert inbox(assigned[0])[0]["cash_due"] == "35.00"
    assert deliver(*assigned, picked_up, cash_collected="35").status_code == 200


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("competing", ["duplicate", "cancel", "authorize_cash"])
def test_racing_http_proofs_and_operations(dispatch, assigned, picked_up, competing):
    trip, _, _ = dispatch
    ops, _, grant = _platform_cookie_client("ops@example.test", operations=True)
    barrier = Barrier(2, timeout=10)

    def race(action):
        try:
            barrier.wait()
            if action in ("cancel", "authorize_cash"):
                data = {
                    "action": action,
                    "grant_id": grant.pk,
                    "order_id": str(trip.order_id),
                    "reason": "Service issue",
                }
                if action == "cancel":
                    data["after_pickup"] = "yes"
                else:
                    data["amount"] = "30.00"
                return ops.post(
                    ORDER_ACTIONS_URL, data, content_type="application/json"
                ).status_code
            (rider, client), key = assigned
            device = rider, Client(**client.defaults)
            return deliver(device, key, picked_up, cash_collected="35.00").status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        completion, other = pool.map(race, ["deliver", competing])
    if competing == "duplicate" or completion == 200:
        assert 200 in (completion, other)
        assert completion in (200, 409)
        assert other in ((200, 409) if competing == "duplicate" else (409,))
        assert deliver(*assigned, picked_up, cash_collected="35.00").status_code == 200
        assert_completed(trip, *assigned, Decimal("35.00"))
        assert not hasattr(trip, "cash_exception")
    else:
        assert completion in (404, 409) and other == 200
        assert not DeliveryProof.objects.exists()
        assert not trip.order.events.filter(event_type="delivered").exists()
        if competing == "cancel":
            assert deliver(*assigned, picked_up, cash_collected="35").status_code == 404
            assert not inbox(assigned[0])
        else:
            assert deliver(*assigned, picked_up, cash_collected="35").status_code == 409
            assert deliver(*assigned, picked_up, cash_collected="30").status_code == 200
            assert_completed(trip, *assigned, Decimal("30.00"))
