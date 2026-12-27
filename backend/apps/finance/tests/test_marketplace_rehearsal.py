"""Exercise #173 through PostgreSQL-backed HTTP endpoints with isolated identities."""

import pytest

from apps.catalog.tests import conftest
from apps.orders.tests.test_delivery_cases import report, resolve
from apps.support.tests.test_investigation_api import CASES_URL, STAFF_ACTION_API, STAFF_CASES_API

from .fixtures import finance_staff_client, post_json, staff_cookie_client
from .journeys import DRIVER_COMPLETE_URL, deliver_order_via_http, use_fast_hasher
from .test_99 import (
    _approve_driver_fee_terms,
    _provider_verify_order_http,
    _record_handover_http,
    _today_window,
)
from .test_settlements_contract import BATCHES, PAYOUTS, exchange, write
from .test_statements_contract import URL as STATEMENTS
from .test_statements_contract import validate
from .test_workspace_balance import DRIVER_BALANCE_URL

seeded = conftest.seeded


def _actor(permission):
    return staff_cookie_client(f"{permission}@example.test", **{permission: True})


class _Kitchen:
    """Read the real kitchen feed immediately before the journey's acceptance request."""

    def __init__(self, restaurant):
        self.client, _, self.grant = staff_cookie_client(
            "prep@example.test", role="restaurant", restaurant=restaurant, member_role="kitchen"
        )
        self.alerts = []

    def post(self, url, *args, **kwargs):
        if url.endswith("/accept"):
            response = self.client.get("/api/v1/workspace/alerts", {"grant_id": self.grant.pk})
            assert response.status_code == 200, response.content
            self.alerts = response.json()["alerts"]
        return self.client.post(url, *args, **kwargs)


def _reconcile_payout(restaurant, reference, period):
    preparer, reviewer = _actor("settlement_prepare"), _actor("settlement_review")
    recorder, checker = _actor("payout_record"), _actor("payout_reconcile")
    filters = {
        **period,
        "beneficiary_type": "restaurant",
        "beneficiary_id": str(restaurant.pk),
    }
    (group,) = exchange(preparer[0].get(BATCHES, filters), 200)["preview"]
    (entry,) = group["eligible_entries"]
    assert entry["order_reference"] == reference
    assert group["eligible_total"] == "46.13"
    prepared = write(
        preparer, BATCHES, action="prepare", entry_ids=[entry["ledger_entry_id"]], **filters
    )
    batch = exchange(prepared, 201)["batch"]
    exchange(
        write(
            reviewer,
            BATCHES,
            action="approve",
            batch_id=batch["id"],
            revision=batch["revision"],
            reason="Totals agree with the statement",
        ),
        200,
    )
    transfer = {
        "batch_id": batch["id"],
        "reference": f"TEST-{reference}",
        "evidence": "Simulated transfer receipt",
    }
    exchange(write(recorder, PAYOUTS, action="record", **transfer), 201)
    exchange(write(recorder, PAYOUTS, action="record", **transfer), 200)
    exchange(write(checker, PAYOUTS, action="reconcile", amount="46.13", **transfer), 200)
    (row,) = exchange(checker[0].get(PAYOUTS, {"batch_id": batch["id"]}), 200)["batches"]
    assert row["recorded"] == row["reconciled"] == "46.13"
    assert row["checked"] and row["outstanding"] == "0.00" and not row["discrepancy"]


@pytest.mark.django_db
@pytest.mark.parametrize("mode", ["merchant", "platform"])
@pytest.mark.parametrize("payment", ["cash_on_delivery", "electronic"])
def test_delivery_to_reconciled_restaurant_payout(settings, seeded, mode, payment):
    use_fast_hasher(settings)
    finance, _, grant = finance_staff_client()
    _approve_driver_fee_terms(finance, grant, seeded)
    kitchen = _Kitchen(seeded)
    journey = deliver_order_via_http(
        settings,
        seeded,
        price="51.25",
        fee="3.00",
        payment_method=payment,
        mode=mode,
        kitchen=(kitchen, kitchen.grant),
    )
    order = journey["order"]
    reference = order["reference"]
    (alert,) = kitchen.alerts
    assert alert["kind"] == "new_order" and alert["reference"] == reference
    assert order["total"] == "54.25"
    assert journey["receipt"]["reference"] == reference
    assert journey["receipt"]["order_status"] == "delivered"
    cash = payment == "cash_on_delivery"
    handoff = {
        "grant_id": journey["driver"].grant_id,
        "offer_id": journey["offer_id"],
        "code": journey["delivery_code"],
    }
    if cash:
        handoff["cash_collected"] = "54.25"
    retry = post_json(journey["driver_client"], DRIVER_COMPLETE_URL, handoff)
    assert retry.status_code == 200, retry.content
    assert retry.json() == journey["deliver_response"].json()
    review = post_json(
        journey["customer_client"],
        "/api/v1/account/reviews",
        {"order_id": order["id"], "rating": 5},
    )
    assert review.status_code == 201, review.content
    assert review.json()["review"]["order_id"] == order["id"]

    start, end = _today_window()
    period = {"start": start, "end": end, "currency": "ILS"}
    balance = journey["driver_client"].get(
        DRIVER_BALANCE_URL, {**period, "grant_id": journey["driver"].grant_id}
    )
    (shift,) = balance.json()["shifts"]
    (trip,) = shift["trips"]
    assert trip["order_reference"] == reference
    assert shift["delivery_earnings"] == "3.00"
    assert shift["cash_owed"] == ("54.25" if cash else "0.00")

    if cash:
        cashier, _, cashier_grant = staff_cookie_client("vault@example.test", cashier=True)
        _record_handover_http(cashier, cashier_grant, reference, "54.25", ref="TEST-SLIP")
        cleared = journey["driver_client"].get(
            DRIVER_BALANCE_URL, {**period, "grant_id": journey["driver"].grant_id}
        )
        assert cleared.json()["shifts"][0]["cash_owed"] == "0.00"
    else:
        auditor, _, provider_grant = staff_cookie_client(
            "processor@example.test", provider_reconcile=True
        )
        _provider_verify_order_http(auditor, provider_grant, reference)

    owner, _, owner_grant = staff_cookie_client(
        "owner@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    query = {**period, "format": "json", "grant_id": owner_grant.pk}
    statement = validate(owner.get(STATEMENTS, query))
    (entry,) = statement["rows"]
    assert entry["order_id"] == order["id"]
    # 10% × 51.25 is 5.125, rounded to 5.12 under HALF_EVEN.
    assert statement["totals"]["commissions"] == "5.12"
    assert statement["totals"]["net_payable"] == "46.13"
    _reconcile_payout(seeded, reference, period)
    detail = validate(owner.get(STATEMENTS, {**query, "order_id": order["id"]}))
    assert detail["order"]["reference"] == reference
    assert detail["entries"] == [entry]


@pytest.mark.django_db
def test_failed_handoff_escalates_to_operations_and_returns_one_public_resolution(settings, seeded):
    journey = deliver_order_via_http(settings, seeded, complete=False)
    order = journey["order"]
    device = journey["driver"], journey["driver_client"]
    driver_case = report(device, journey["offer_id"], reason="failed_handoff").json()["case_id"]
    customer = journey["customer_client"]
    payload = {
        "topic": "delivery_issue",
        "order_id": order["id"],
        "subject": "Delivery did not arrive",
        "message": "Please check the handoff.",
        "submission_key": "missing-delivery",
        "locale": "en",
    }
    created = post_json(customer, CASES_URL, payload)
    assert created.status_code == 201, created.content
    ref = created.json()["reference"]
    assert post_json(customer, CASES_URL, payload).json()["reference"] == ref
    agent, _, grant = _actor("support")

    def act(action, **fields):
        case = agent.get(STAFF_CASES_API, {"reference": ref}).json()
        assert case["order"]["reference"] == order["reference"]
        data = {
            "reference": ref,
            "grant_id": grant.pk,
            "revision": case["revision"],
            "action": action,
            "submission_key": f"rehearsal-{action}",
            **fields,
        }
        response = post_json(agent, STAFF_ACTION_API, data)
        assert response.status_code == 200, response.content
        return response.json()

    act("assign")
    note = "Check internal driver report"
    escalated = act("escalate", escalated_to="operations", reason=note)
    assert escalated["status"] == "escalated"
    operations = _actor("operations")
    for _ in range(2):
        assert resolve(operations, driver_case, "fail").status_code == 200
    receipt = customer.get(f"/api/v1/account/orders/{order['id']}").json()
    assert receipt["order_status"] == "failed"
    assert receipt["payment_status"] == "uncollected"
    assert sum(row["to_status"] == "failed" for row in receipt["timeline"]) == 1
    act("resolve", outcome="order_issue_confirmed", summary="Delivery failed. No cash due.")
    history = customer.get(CASES_URL, {"reference": ref}).json()
    assert history["status"] == "resolved"
    assert history["order"]["reference"] == order["reference"]
    assert [e["event_type"] for e in history["events"]].count("resolved") == 1
    assert note not in str(history)
