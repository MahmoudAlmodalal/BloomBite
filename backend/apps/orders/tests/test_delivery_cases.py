from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from threading import Barrier
from unittest.mock import patch

import pytest
from django.db import connections
from django.test import Client

from apps.accounts.models import OperatorEvent
from apps.accounts.tests.test_addresses import post
from apps.orders.models import CashException, DeliveryCase, DeliveryProof
from apps.orders.tests import test_delivery
from apps.orders.tests.test_delivery import deliver
from apps.orders.tests.test_expiry_and_console import (
    CUSTOMER_ORDERS_URL,
    ORDER_ACTIONS_URL,
    ORDER_TIMELINE_URL,
    ORDERS_API_URL,
    _platform_cookie_client,
)
from apps.orders.tests.test_offers import driver, inbox
from apps.orders.tests.test_pickup import collect, queue

pytestmark = pytest.mark.django_db
dispatch = test_delivery.dispatch
assigned = test_delivery.assigned
ready = test_delivery.ready
receipt = test_delivery.receipt
picked_up = test_delivery.picked_up


def report(device, key, **overrides):
    rider, client = device
    payload = {
        "grant_id": rider.grant_id,
        "offer_id": key,
        "reason": "unreachable",
        "details": "Private gate locked",
        "attempt": 1,
    }
    return post(client, "/api/v1/delivery/cases", **(payload | overrides))


@pytest.fixture
def ops():
    return _platform_cookie_client("ops@example.test", operations=True)


def resolve(ops, case_id, decision, **overrides):
    client, _, grant = ops
    data = {
        "action": "resolve_case",
        "case_id": str(case_id),
        "grant_id": grant.pk,
        "decision": decision,
        "reason": "Internal decision note",
        "after_pickup": "yes",
    }
    return client.post(ORDER_ACTIONS_URL, data | overrides, content_type="application/json")


def test_driver_scope_and_evidence(dispatch, assigned, ready, settings):
    trip, _, _ = dispatch
    assert report(*assigned).status_code == 409
    assert collect(*assigned, ready[2]).status_code == 200
    assert report(driver(trip.order.restaurant, "other"), assigned[1]).status_code == 404
    for bad in [
        {"details": " "},
        {"details": "x" * 501},
        {"reason": "cancel"},
        {"decision": "retry"},
        {"attempt": True},
        {"cash_offered": "0"},
        {"reason": "cash_discrepancy"},
        {"reason": "cash_discrepancy", "cash_offered": "-1"},
        {"reason": "cash_discrepancy", "cash_offered": "35.00"},
    ]:
        assert report(*assigned, **bad).status_code == 400
    assert report(*assigned, attempt=2).status_code == 409
    settings.MERCHANT_DRIVERS_ENABLED = False
    assert report(*assigned).status_code == 409
    assert not DeliveryCase.objects.exists()


def test_report_pauses_handoff_and_requires_operations(
    dispatch, assigned, picked_up, ready, receipt, ops
):
    trip, manager, _ = dispatch
    device, _ = assigned
    assert inbox(device)[0]["attempt"] == 1
    case_id = report(*assigned).json()["case_id"]
    assert report(*assigned).json()["case_id"] == case_id
    assert report(*assigned, details="Changed").status_code == 409
    case = DeliveryCase.objects.get()
    assert case.reported_by == device[0].grant.user and case.details == "Private gate locked"
    assert not case.resolved_at
    assert deliver(*assigned, picked_up, cash_collected="35").status_code == 409
    assert collect(*assigned, ready[2]).status_code == 409
    row = inbox(device)[0]
    assert row["order_status"] == "delivery_review" and "cash_due" not in row
    for view in (receipt(), queue(*ready[:2])):
        assert view["order_status"] == "delivery_review" and view["payment_status"] == "cash_due"
        assert case.details not in str(view) and "delivery_code" not in view
        assert [e["event_type"] for e in view["timeline"]].count("delivery_reported") == 1
    assert case.details in ops[0].get(ORDERS_API_URL).content.decode()
    support = _platform_cookie_client("support@example.test", support=True)
    assert case.details not in support[0].get(ORDER_TIMELINE_URL, {"order_id": str(trip.order_id)}).content.decode()
    assert resolve(support, case_id, "fail").status_code == 403
    for client in (manager, device[1]):
        assert (
            client.post(
                ORDER_ACTIONS_URL, {"action": "resolve_case"}, content_type="application/json"
            ).status_code
            == 403
        )
    for bad in [{"reason": " "}, {"after_pickup": "no"}, {"amount": "20"}]:
        assert resolve(ops, case_id, "fail", **bad).status_code == 400
    assert resolve(ops, case_id, "deliver").status_code == 400
    assert resolve(ops, case_id, "approve_cash").status_code == 409
    for action, extra in (
        ("authorize_cash", {"amount": "20"}),
        ("cancel", {"after_pickup": "yes"}),
    ):
        data = {
            "order_id": str(trip.order_id),
            "grant_id": ops[2].pk,
            "reason": "Stale form",
            "action": action,
        }
        assert (
            ops[0].post(ORDER_ACTIONS_URL, data | extra, content_type="application/json").status_code
            == 409
        )
    assert not CashException.objects.exists() and not DeliveryProof.objects.exists()
    assert resolve(ops, case_id, "retry").status_code == 200
    assert report(*assigned).json()["case_id"] == case_id
    assert inbox(device)[0]["attempt"] == 2
    assert receipt()["order_status"] == "out_for_delivery"
    assert receipt()["delivery_code"] != picked_up
    assert deliver(*assigned, picked_up, cash_collected="35").status_code == 400
    next_id = report(*assigned, attempt=2, reason="failed_handoff").json()["case_id"]
    assert next_id != case_id
    assert resolve(ops, case_id, "retry").status_code == 200
    assert resolve(ops, case_id, "cancel").status_code == 409
    assert receipt()["order_status"] == "delivery_review"
    assert DeliveryCase.objects.filter(resolved_at=None).get().attempt == 2
    assert (
        "Internal decision note"
        in ops[0].get(ORDER_TIMELINE_URL, {"order_id": str(trip.order_id)}).content.decode()
    )


@pytest.mark.parametrize("decision,status", [("fail", "failed"), ("cancel", "cancelled")])
def test_terminal_decision_releases_and_revokes(
    dispatch, assigned, picked_up, ready, receipt, ops, decision, status
):
    trip, _, _ = dispatch
    customer = Client()
    assert (
        post(
            customer,
            "/api/v1/auth/login",
            email=trip.order.customer.email,
            password="secret password",
        ).status_code
        == 200
    )
    case_id = report(*assigned, reason="failed_handoff").json()["case_id"]
    assert customer.get(CUSTOMER_ORDERS_URL, {"scope": "current"}).json()["orders"]
    assert (
        post(
            customer,
            f"{CUSTOMER_ORDERS_URL}/{trip.order_id}/cancel-request",
            reason="Please cancel",
        ).status_code
        == 200
    )
    assert "Please cancel" in ops[0].get(ORDERS_API_URL, {"queue": "exceptions"}).content.decode()
    for _ in range(2):
        assert resolve(ops, case_id, decision).status_code == 200
    assert resolve(ops, case_id, decision, reason="New reason").status_code == 409
    case = DeliveryCase.objects.get()
    assert case.resolved_by == ops[1] and case.decision == decision
    assert (
        case.resolution_reason == "Internal decision note" and case.resolved_at >= case.reported_at
    )
    assert case.offer.ended_at and case.offer.status in ("released", "cancelled")
    assert case.offer.trip.status == status
    assert not inbox(assigned[0])
    assert report(*assigned).status_code == 404
    assert collect(*assigned, ready[2]).status_code == 404
    assert deliver(*assigned, picked_up, cash_collected="35").status_code == 404
    assert not DeliveryProof.objects.exists()
    assert not customer.get(CUSTOMER_ORDERS_URL, {"scope": "current"}).json()["orders"]
    assert (
        customer.get(CUSTOMER_ORDERS_URL, {"scope": "past"}).json()["orders"][0]["order_status"]
        == status
    )
    view = receipt()
    assert view["order_status"] == view["delivery_status"] == status
    assert view["payment_status"] == "uncollected" and "delivery_code" not in view
    assert case.details not in str(view) and case.resolution_reason not in str(view)
    assert sum(e["to_status"] == status for e in view["timeline"]) == 1
    assert (
        OperatorEvent.objects.filter(operator_id=ops[1].pk, reason=case.resolution_reason).count()
        == 1
    )


@pytest.mark.parametrize("amount", ["0.00", "30.25"])
def test_cash_approval_requires_separate_delivery_proof(assigned, picked_up, receipt, ops, amount):
    data = {"reason": "cash_discrepancy", "cash_offered": amount}
    case_id = report(*assigned, **data).json()["case_id"]
    assert report(*assigned, **data).json()["case_id"] == case_id
    assert report(*assigned, reason="cash_discrepancy", cash_offered="25").status_code == 409
    assert not DeliveryProof.objects.exists()
    for _ in range(2):
        assert resolve(ops, case_id, "approve_cash").status_code == 200
    case = DeliveryCase.objects.get()
    assert case.cash_due == Decimal("35.00") and case.cash_offered == Decimal(amount)
    assert case.waiver.amount == Decimal(amount) and case.waiver.authorized_by == ops[1]
    assert OperatorEvent.objects.filter(action="order_cash_exception").count() == 1
    assert inbox(assigned[0])[0]["cash_due"] == amount
    view = receipt()
    assert view["payment_status"] == "cash_due" and view["approved_cash"] == amount
    assert view["total"] == "35.00" and case.resolution_reason not in str(view)
    assert deliver(*assigned, view["delivery_code"], cash_collected="35").status_code == 409
    assert not DeliveryProof.objects.exists()
    assert deliver(*assigned, view["delivery_code"], cash_collected=amount).status_code == 200
    assert DeliveryProof.objects.get().cash_collected == Decimal(amount)
    assert receipt()["payment_status"] == "paid" and receipt()["approved_cash"] == amount


def test_prepaid_failure_and_atomic_resolution(dispatch, assigned, ready, receipt, ops):
    trip, _, _ = dispatch
    trip.order.payment_method = "electronic"
    trip.order.payment_status = "paid"
    trip.order.save(update_fields=["payment_method", "payment_status"])
    assert collect(*assigned, ready[2]).status_code == 200
    assert report(*assigned, reason="cash_discrepancy", cash_offered="0").status_code == 400
    case_id = report(*assigned).json()["case_id"]
    with (
        patch("apps.orders.cases.audit.record", side_effect=RuntimeError),
        pytest.raises(RuntimeError),
    ):
        resolve(ops, case_id, "fail")
    assert not DeliveryCase.objects.get().resolved_at
    assert inbox(assigned[0])[0]["order_status"] == "delivery_review"
    assert resolve(ops, case_id, "fail").status_code == 200
    assert receipt()["payment_status"] == "paid" and not DeliveryProof.objects.exists()


@pytest.mark.django_db(transaction=True)
def test_concurrent_operations_decisions(assigned, picked_up, ops, receipt):
    case_id = report(*assigned, reason="cash_discrepancy", cash_offered="10").json()["case_id"]
    second = _platform_cookie_client("second@example.test", operations=True)
    barrier = Barrier(2, timeout=10)

    def decide(actor, decision):
        try:
            barrier.wait()
            return resolve(actor, case_id, decision).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(decide, [ops, second], ["approve_cash", "fail"]))
    assert sorted(results) == [200, 409]
    case = DeliveryCase.objects.get()
    assert case.resolved_by == (ops if results[0] == 200 else second)[1]
    assert CashException.objects.exists() == (case.decision == "approve_cash")
    assert bool(inbox(assigned[0])) == (case.decision == "approve_cash")
    assert receipt()["order_status"] == (
        "failed" if case.decision == "fail" else "out_for_delivery"
    )
    assert not DeliveryProof.objects.exists()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("competing", ["report", "delivery"])
def test_concurrent_report_and_handoff(assigned, picked_up, receipt, competing):
    (rider, client), key = assigned
    barrier = Barrier(2, timeout=10)

    def race(action):
        device = rider, Client(**client.defaults)
        try:
            barrier.wait()
            if action == "report":
                return report(device, key).status_code
            return deliver(device, key, picked_up, cash_collected="35").status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = list(pool.map(race, ["report", competing]))
    assert 200 in statuses and set(statuses) <= {200, 404, 409}
    view = receipt()
    if view["order_status"] == "delivery_review":
        if competing == "delivery":
            assert statuses == [200, 409]
        assert view["payment_status"] == "cash_due"
        assert not DeliveryProof.objects.exists()
        assert DeliveryCase.objects.count() == 1
        assert report(*assigned).json()["case_id"] == str(DeliveryCase.objects.get().pk)
        assert [e["event_type"] for e in view["timeline"]].count("delivery_reported") == 1
    else:
        assert competing == "delivery" and statuses[0] in (404, 409)
        assert view["order_status"] == "delivered" and view["payment_status"] == "paid"
        assert DeliveryProof.objects.count() == 1 and not DeliveryCase.objects.exists()
