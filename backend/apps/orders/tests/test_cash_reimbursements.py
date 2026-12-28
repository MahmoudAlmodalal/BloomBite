from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from django.db import connections

from apps.orders.tests import test_delivery
from apps.orders.tests.test_delivery import deliver
from apps.orders.tests.test_expiry_and_console import (
    ORDERS_CONSOLE_URL,
    _platform_cookie_client,
)

pytestmark = pytest.mark.django_db
dispatch = test_delivery.dispatch
assigned = test_delivery.assigned
ready = test_delivery.ready
receipt = test_delivery.receipt
picked_up = test_delivery.picked_up

CASH = "/api/v1/staff/cash-reimbursements"
CASH_ACTIONS = "/api/v1/staff/cash-reimbursements/actions"
ORDER_ACTIONS = "/api/v1/staff/order-actions"


@pytest.fixture
def finance(settings):
    settings.PAYMENT_PROVIDER = ""
    settings.PAYMENT_SANDBOX_APPROVED = False
    return _platform_cookie_client("finance@example.test", finance=True)


def approval(grant, order):
    return {
        "grant_id": grant.pk,
        "action": "approve",
        "reference": order.reference,
        "claim": "CASE-542",
        "amount": "20.00",
        "reason": "Missing dish",
        "evidence": "Signed complaint",
    }


def _cash_post(client, payload):
    return client.post(CASH_ACTIONS, payload, content_type="application/json")


def test_only_finance_can_approve_documented_collected_cash(
    finance, dispatch, assigned, picked_up, receipt
):
    staff, _, grant = finance
    order = dispatch[0].order
    data = approval(grant, order)
    ops, _, other = _platform_cookie_client("ops@example.test", operations=True)
    assert ops.get(CASH).status_code == 403
    assert _cash_post(ops, dict(data, grant_id=other.pk)).status_code == 403
    assert _cash_post(staff, data).status_code == 409
    assert (
        ops.post(
            ORDER_ACTIONS,
            {
                "grant_id": other.pk,
                "action": "authorize_cash",
                "order_id": str(order.pk),
                "amount": "20.00",
                "reason": "Service adjustment",
            },
            content_type="application/json",
        ).status_code
        == 200
    )
    assert deliver(*assigned, picked_up, cash_collected="20.00").status_code == 200
    for field in ("evidence", "reason", "claim"):
        assert _cash_post(staff, {**data, field: " "}).status_code == 400
    assert _cash_post(staff, dict(data, amount="20.01")).status_code == 409
    assert _cash_post(staff, data).status_code == 200
    assert _cash_post(staff, dict(data, claim="CASE-543", amount="0.01")).status_code == 409
    page = staff.get(CASH).content.decode()
    for value in (
        "CASE-542",
        "Missing dish",
        "Signed complaint",
        "finance@example.test",
        order.reference,
    ):
        assert value in page
    assert "Signed complaint" not in str(receipt())


def test_failed_cash_payout_retries_and_reconciles_once(
    finance, dispatch, assigned, picked_up, receipt
):
    staff, _, grant = finance
    assert deliver(*assigned, picked_up, cash_collected="35.00").status_code == 200
    data = dict(approval(grant, dispatch[0].order), amount="10.00")
    assert _cash_post(staff, data).status_code == 200
    assert _cash_post(staff, dict(data, claim="case-542")).status_code == 409
    payout = {"grant_id": grant.pk, "claim": "CASE-542", "revision": 1, "action": "complete"}
    assert _cash_post(staff, payout).status_code == 400
    assert _cash_post(staff, dict(payout, action="fail", evidence="No recipient")).status_code == 200
    [result] = receipt()["returns"]
    assert result == {
        "kind": "cash",
        "amount": "10.00",
        "currency": "ILS",
        "status": "failed",
        "created_at": result["created_at"],
    }
    assert _cash_post(staff, dict(data, claim="CASE-543", amount="25.01")).status_code == 409
    retry = dict(payout, action="retry", revision=2, evidence="Recipient available")
    assert _cash_post(staff, retry).status_code == 200
    assert receipt()["returns"][0]["status"] == "pending"
    assert _cash_post(staff, dict(payout, evidence="Stale receipt")).status_code == 409
    completion = dict(payout, revision=3, evidence="Payout slip 114")
    assert _cash_post(staff, completion).status_code == 200
    assert _cash_post(staff, completion).status_code == 409
    assert _cash_post(staff, dict(retry, revision=4)).status_code == 409
    page = staff.get(CASH).content.decode()
    assert page.count("Payout slip 114") == 1
    assert "Recipient available" in page and "No recipient" in page
    assert "Stale receipt" not in page
    assert receipt()["returns"][0]["status"] == "completed"
    assert "Payout slip 114" not in str(receipt())
    assert _cash_post(staff, dict(data, claim="CASE-543", amount="25.00")).status_code == 200
    assert _cash_post(staff, dict(data, claim="CASE-544", amount="0.01")).status_code == 409


@pytest.mark.django_db(transaction=True)
def test_two_finance_approvals_cannot_exceed_collected_cash(
    finance, dispatch, assigned, picked_up, receipt
):
    assert deliver(*assigned, picked_up, cash_collected="35.00").status_code == 200
    second = _platform_cookie_client("other@example.test", finance=True)
    order = dispatch[0].order
    barrier = Barrier(2, timeout=10)

    def submit(operator, claim):
        staff, _, grant = operator
        try:
            barrier.wait()
            return _cash_post(staff, dict(approval(grant, order), claim=claim)).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = pool.map(submit, (finance, second), ("CASE-A", "CASE-B"))
        assert sorted(results) == [200, 409]
    [item] = receipt()["returns"]
    assert item["amount"] == "20.00" and item["status"] == "pending"
