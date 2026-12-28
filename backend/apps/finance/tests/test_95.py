"""PostgreSQL HTTP tests for #95 finance adjustments, refunds, and exceptions."""

from datetime import UTC, timedelta
from uuid import uuid4

import pytest
from django.test import Client
from django.utils import timezone

from apps.catalog.tests import conftest as catalog_conftest
from apps.finance.tests.fixtures import (
    ORDERS_URL,
    approve_terms_via_http,
    finance_staff_client,
    post_json,
    staff_cookie_client,
)
from apps.finance.tests.journeys import (
    LEDGER_CONSOLE_URL,
    deliver_order_via_http,
    enable_payment_simulator,
    make_customer,
    place_order_http,
    setup_delivery_and_item,
    use_fast_hasher,
)

pytestmark = pytest.mark.django_db
seeded = catalog_conftest.seeded

ADJUSTMENTS_URL = "/api/v1/staff/console/adjustments"
REFUNDS_URL = "/api/v1/staff/refunds/issue"
CASH_URL = "/api/v1/staff/cash-reimbursements/actions"
PAYMENTS_CONSOLE_URL = "/api/v1/staff/payments/reconcile"
HANDOVERS_URL = "/api/v1/staff/console/handovers"
PROVIDER_URL = "/api/v1/staff/console/provider"


@pytest.fixture(autouse=True)
def _setup_env(settings):
    use_fast_hasher(settings)


def _ledger_order(finance, order_ref):
    resp = finance.get(LEDGER_CONSOLE_URL, {"format": "json", "reference": order_ref})
    assert resp.status_code == 200, resp.content
    return resp.json()


def _verify_provider_via_http(order_ref, *, currency="ILS", amount="100.00", report_key=None):
    recon, _, recon_grant = staff_cookie_client(
        f"recon-{uuid4().hex[:8]}@example.test",
        role="platform",
        provider_reconcile=True,
    )
    today = timezone.now().astimezone(UTC).date()
    start = (today - timedelta(days=1)).isoformat()
    end = (today + timedelta(days=1)).isoformat()
    unreported = recon.get(
        PROVIDER_URL,
        {
            "format": "json",
            "start": start,
            "end": end,
            "currency": currency,
            "reference": order_ref,
        },
    )
    assert unreported.status_code == 200, unreported.content
    pay_row = next(
        row
        for row in unreported.json()["unreported_expected"]
        if row["record_type"] == "payment" and row["order_reference"] == order_ref
    )
    imported = post_json(
        recon,
        f"{PROVIDER_URL}?format=json",
        {
            "grant_id": recon_grant.pk,
            "action": "import",
            "start": start,
            "end": end,
            "currency": currency,
            "provider_name": "simulator",
            "report_key": report_key or f"rep-95-{order_ref}",
            "records": [
                {
                    "record_type": "payment",
                    "provider_reference": pay_row["provider_reference"],
                    "amount": amount,
                    "currency": currency,
                    "status": "settled",
                }
            ],
        },
    )
    assert imported.status_code == 201, imported.content
    return imported.json()


def _verify_cash_handover_via_http(
    order_ref, *, currency="ILS", amount="100.00", handover_ref=None
):
    cashier, _, cashier_grant = staff_cookie_client(
        f"cashier-{uuid4().hex[:8]}@example.test",
        role="platform",
        cashier=True,
    )
    recorded = post_json(
        cashier,
        f"{HANDOVERS_URL}?format=json",
        {
            "grant_id": cashier_grant.pk,
            "action": "record_handover",
            "order_reference": order_ref,
            "handover_reference": handover_ref or f"HOV-95-{order_ref}",
            "amount": amount,
            "currency": currency,
            "received_at": timezone.now().astimezone(UTC).isoformat(),
            "evidence": f"slip:{order_ref}",
        },
    )
    assert recorded.status_code == 201, recorded.content
    assert recorded.json()["order"]["handover_status"] == "verified"
    assert recorded.json()["order"]["clearance"]["cash_verified"] is True
    assert recorded.json()["order"]["clearance"]["disputed"] is False
    return recorded.json()


def _approve_terms(
    finance,
    grant,
    restaurant,
    *,
    currency="ILS",
    commission_basis="merchandise_subtotal",
    commission_rate_percent="10.00",
    delivery_responsibility="merchant",
    fee_allocation="delivery_owner",
    discount_funding="restaurant",
    rounding_policy="HALF_EVEN",
    effective_from=None,
    payout_evidence_ref="EVD-95",
):
    return approve_terms_via_http(
        finance,
        grant,
        restaurant,
        currency=currency,
        commission_basis=commission_basis,
        commission_rate_percent=commission_rate_percent,
        delivery_responsibility=delivery_responsibility,
        fee_allocation=fee_allocation,
        discount_funding=discount_funding,
        rounding_policy=rounding_policy,
        effective_from=effective_from,
        effective_immediately=effective_from is None,
        payout_evidence_ref=payout_evidence_ref,
    )


def test_partial_and_full_processor_refund_allocate_with_frozen_terms_and_invalidate_provider(
    settings, seeded
):
    finance, _, grant = finance_staff_client()
    _approve_terms(finance, grant, seeded, commission_rate_percent="10.00")

    journey = deliver_order_via_http(
        settings, seeded, payment_method="electronic", mode="merchant", price="100.00", fee="0.00"
    )
    order_ref = journey["order"]["reference"]
    _verify_provider_via_http(order_ref, currency="ILS", amount="100.00")
    before_ledger = _ledger_order(finance, order_ref)
    sale_entry = next(entry for entry in before_ledger["entries"] if entry["kind"] == "sale")
    assert sale_entry["clearance"] == {
        "cash_verified": False,
        "provider_verified": True,
        "disputed": False,
    }
    assert sale_entry["payout_eligible"] is True
    sale_id = sale_entry["id"]

    # Prospective rate change after delivery must not alter refund allocation.
    _approve_terms(
        finance,
        grant,
        seeded,
        commission_rate_percent="25.00",
        effective_from=(timezone.now() + timedelta(seconds=1)).isoformat(),
        payout_evidence_ref="EVD-95-NEW",
    )

    first = post_json(
        finance,
        REFUNDS_URL,
        {
            "grant_id": grant.pk,
            "reference": order_ref,
            "claim": "RF-PART-1",
            "amount": "40.00",
            "reason": "Missing item",
            "evidence": "Ticket-101",
        },
    )
    assert first.status_code == 200, first.content

    after_first_ledger = _ledger_order(finance, order_ref)
    sale_after_first = next(
        entry for entry in after_first_ledger["entries"] if entry["kind"] == "sale"
    )
    assert sale_after_first["clearance"] == {
        "cash_verified": False,
        "provider_verified": False,
        "disputed": False,
    }
    assert sale_after_first["payout_eligible"] is False
    assert sale_after_first["hold_reason"] == "provider_unverified"

    # Retry identical claim must not duplicate ledger entry.
    retry = post_json(
        finance,
        REFUNDS_URL,
        {
            "grant_id": grant.pk,
            "reference": order_ref,
            "claim": "RF-PART-1",
            "amount": "40.00",
            "reason": "Missing item",
            "evidence": "Ticket-101",
        },
    )
    assert retry.status_code == 200, retry.content

    # Excess cumulative refund rejected.
    excess = post_json(
        finance,
        REFUNDS_URL,
        {
            "grant_id": grant.pk,
            "reference": order_ref,
            "claim": "RF-EXCESS",
            "amount": "60.01",
            "reason": "Too much",
            "evidence": "Ticket-102",
        },
    )
    assert excess.status_code == 409

    # Remaining 60.00 closes the order cleanly to 0.00.
    second = post_json(
        finance,
        REFUNDS_URL,
        {
            "grant_id": grant.pk,
            "reference": order_ref,
            "claim": "RF-PART-2",
            "amount": "60.00",
            "reason": "Quality issue",
            "evidence": "Ticket-103",
        },
    )
    assert second.status_code == 200, second.content

    resp = finance.get(ADJUSTMENTS_URL, {"format": "json", "reference": order_ref})
    assert resp.status_code == 200, resp.content
    data = resp.json()
    assert len(data["entries"]) == 2
    e1, e2 = data["entries"]
    assert e1["original_id"] == sale_id
    assert e1["channel"] == "processor"
    assert e1["cash"] == "0.00"
    assert e1["processor"] == "-40.00"
    assert e1["restaurant"] == "-36.00"
    assert e1["platform"] == "-4.00"
    assert e1["driver_amount"] == "0.00"
    assert e1["commission"] == "-4.00"
    assert e1["reason"] == "Missing item"
    assert "Ticket-101" in e1["evidence"]
    assert e1["actor_email"] == "finance@example.test"

    assert e2["original_id"] == sale_id
    assert e2["processor"] == "-60.00"
    assert e2["restaurant"] == "-54.00"
    assert e2["platform"] == "-6.00"
    assert e2["commission"] == "-6.00"

    assert data["totals_by_currency"]["ILS"] == {
        "cash": "0.00",
        "processor": "-100.00",
        "restaurant": "-90.00",
        "platform": "-10.00",
        "driver_amount": "0.00",
        "commission": "-10.00",
    }
    assert data["breakdown_by_currency"]["ILS"]["processor_refunds"]["processor"] == "-100.00"
    assert data["breakdown_by_currency"]["ILS"]["cash_reimbursements"]["cash"] == "0.00"
    assert data["exceptions"] == []

    (bal,) = data["balances_by_order"]
    assert bal["net_balance"] == {
        "cash": "0.00",
        "processor": "0.00",
        "restaurant": "0.00",
        "platform": "0.00",
        "driver_amount": "0.00",
        "commission": "0.00",
    }
    assert bal["remaining_refundable"] == "0.00"
    assert bal["unresolved_refund"] is False

    ledger_data = finance.get(LEDGER_CONSOLE_URL, {"format": "json", "reference": order_ref}).json()
    assert len(ledger_data["entries"]) == 3
    assert ledger_data["totals_by_currency"]["ILS"] == {
        "cash": "0.00",
        "processor": "0.00",
        "restaurant": "0.00",
        "platform": "0.00",
        "driver_amount": "0.00",
        "commission": "0.00",
    }


@pytest.mark.parametrize(
    ("rate", "rounding", "expected_platform", "expected_restaurant"),
    [
        ("25.00", "HALF_EVEN", "-0.02", "-0.08"),
        ("25.00", "HALF_UP", "-0.03", "-0.07"),
        ("15.00", "HALF_EVEN", "-0.02", "-0.08"),
        ("15.00", "DOWN", "-0.01", "-0.09"),
        ("15.00", "HALF_DOWN", "-0.01", "-0.09"),
    ],
)
def test_exact_rounding_policies_govern_partial_refund_allocations(
    settings, seeded, rate, rounding, expected_platform, expected_restaurant
):
    finance, _, grant = finance_staff_client()
    _approve_terms(finance, grant, seeded, commission_rate_percent=rate, rounding_policy=rounding)
    journey = deliver_order_via_http(
        settings, seeded, payment_method="electronic", mode="merchant", price="100.00", fee="0.00"
    )
    order_ref = journey["order"]["reference"]
    resp = post_json(
        finance,
        REFUNDS_URL,
        {
            "grant_id": grant.pk,
            "reference": order_ref,
            "claim": f"RF-RND-{rounding}-{rate}",
            "amount": "0.10",
            "reason": "Rounding tie check",
            "evidence": "RND-1",
        },
    )
    assert resp.status_code == 200, resp.content
    data = finance.get(ADJUSTMENTS_URL, {"format": "json", "reference": order_ref}).json()
    (entry,) = data["entries"]
    assert entry["processor"] == "-0.10"
    assert entry["platform"] == expected_platform
    assert entry["commission"] == expected_platform
    assert entry["restaurant"] == expected_restaurant
    assert entry["driver_amount"] == "0.00"


def test_uneven_partial_refunds_with_driver_fee_close_to_exact_zero(settings, seeded):
    finance, _, grant = finance_staff_client()
    _approve_terms(
        finance,
        grant,
        seeded,
        commission_rate_percent="10.00",
        delivery_responsibility="fulfillment_mode",
        fee_allocation="driver",
        rounding_policy="HALF_EVEN",
    )
    journey = deliver_order_via_http(
        settings, seeded, payment_method="apple_pay", mode="platform", price="100.00", fee="5.00"
    )
    order_ref = journey["order"]["reference"]
    for idx in (1, 2, 3):
        posted = post_json(
            finance,
            REFUNDS_URL,
            {
                "grant_id": grant.pk,
                "reference": order_ref,
                "claim": f"RF-SPLIT-{idx}",
                "amount": "35.00",
                "reason": f"Partial {idx}",
                "evidence": f"Split-{idx}",
            },
        )
        assert posted.status_code == 200, posted.content

    data = finance.get(ADJUSTMENTS_URL, {"format": "json", "reference": order_ref}).json()
    e1, e2, e3 = data["entries"]
    assert (e1["restaurant"], e1["platform"], e1["driver_amount"]) == ("-30.00", "-3.33", "-1.67")
    assert (e2["restaurant"], e2["platform"], e2["driver_amount"]) == ("-30.00", "-3.34", "-1.66")
    assert (e3["restaurant"], e3["platform"], e3["driver_amount"]) == ("-30.00", "-3.33", "-1.67")
    (bal,) = data["balances_by_order"]
    assert bal["net_balance"] == {
        "cash": "0.00",
        "processor": "0.00",
        "restaurant": "0.00",
        "platform": "0.00",
        "driver_amount": "0.00",
        "commission": "0.00",
    }


def test_cash_reimbursement_lifecycle_distinguishes_channel_and_holds_until_completed(
    settings, seeded
):
    finance, _, grant = finance_staff_client()
    _approve_terms(finance, grant, seeded, commission_rate_percent="10.00")
    journey = deliver_order_via_http(
        settings,
        seeded,
        payment_method="cash_on_delivery",
        mode="merchant",
        price="100.00",
        fee="0.00",
    )
    order_ref = journey["order"]["reference"]
    _verify_cash_handover_via_http(order_ref, currency="ILS", amount="100.00")
    before_sale = _ledger_order(finance, order_ref)["entries"][0]
    assert before_sale["clearance"] == {
        "cash_verified": True,
        "provider_verified": False,
        "disputed": False,
    }
    assert before_sale["payout_eligible"] is True
    assert (
        finance.get(ADJUSTMENTS_URL, {"format": "json", "reference": order_ref}).json()[
            "exceptions"
        ]
        == []
    )

    # Approve -> pending (unresolved exception, held outside payout eligibility).
    approved = post_json(
        finance,
        CASH_URL,
        {
            "grant_id": grant.pk,
            "action": "approve",
            "reference": order_ref,
            "claim": "CASH-1",
            "amount": "30.00",
            "reason": "Damaged dish",
            "evidence": "Photo-1",
        },
    )
    assert approved.status_code == 200, approved.content
    mid = finance.get(ADJUSTMENTS_URL, {"format": "json", "reference": order_ref}).json()
    assert mid["entries"] == []
    assert len(mid["exceptions"]) == 1
    assert mid["exceptions"][0]["type"] == "unresolved_cash_reimbursement"
    assert mid["exceptions"][0]["payout_eligible"] is False
    assert mid["exceptions"][0]["hold_reason"] == "unresolved_refund"
    assert mid["balances_by_order"][0]["unresolved_refund"] is True
    assert mid["balances_by_order"][0]["payout_eligible"] is False
    assert mid["balances_by_order"][0]["hold_reason"] == "unresolved_refund"
    mid_sale = _ledger_order(finance, order_ref)["entries"][0]
    assert mid_sale["payout_eligible"] is False
    assert mid_sale["hold_reason"] == "unresolved_refund"

    # Fail -> still unresolved; excess cumulative cash claim rejected.
    failed = post_json(
        finance,
        CASH_URL,
        {
            "grant_id": grant.pk,
            "action": "fail",
            "claim": "CASH-1",
            "revision": 1,
            "evidence": "No answer",
        },
    )
    assert failed.status_code == 200, failed.content
    failed_data = finance.get(ADJUSTMENTS_URL, {"format": "json", "reference": order_ref}).json()
    assert failed_data["exceptions"][0]["status"] == "failed"
    assert failed_data["balances_by_order"][0]["unresolved_refund"] is True
    excess = post_json(
        finance,
        CASH_URL,
        {
            "grant_id": grant.pk,
            "action": "approve",
            "reference": order_ref,
            "claim": "CASH-2",
            "amount": "70.01",
            "reason": "Excess",
            "evidence": "Bad",
        },
    )
    assert excess.status_code == 409

    # Retry -> still unresolved.
    retried = post_json(
        finance,
        CASH_URL,
        {
            "grant_id": grant.pk,
            "action": "retry",
            "claim": "CASH-1",
            "revision": 2,
            "evidence": "Customer reachable",
        },
    )
    assert retried.status_code == 200, retried.content
    retried_data = finance.get(ADJUSTMENTS_URL, {"format": "json", "reference": order_ref}).json()
    assert retried_data["exceptions"][0]["status"] == "pending"
    assert retried_data["balances_by_order"][0]["unresolved_refund"] is True

    # Complete -> posts balanced cash entry; clearance flags untouched; exceptions cleared.
    completed = post_json(
        finance,
        CASH_URL,
        {
            "grant_id": grant.pk,
            "action": "complete",
            "claim": "CASH-1",
            "revision": 3,
            "evidence": "Slip-77",
        },
    )
    assert completed.status_code == 200, completed.content

    # Stale duplicate completion rejected.
    assert (
        post_json(
            finance,
            CASH_URL,
            {
                "grant_id": grant.pk,
                "action": "complete",
                "claim": "CASH-1",
                "revision": 3,
                "evidence": "Slip-77",
            },
        ).status_code
        == 409
    )

    after_ledger = _ledger_order(finance, order_ref)
    after_sale = next(entry for entry in after_ledger["entries"] if entry["kind"] == "sale")
    assert after_sale["clearance"] == {
        "cash_verified": True,
        "provider_verified": False,
        "disputed": False,
    }
    assert after_sale["payout_eligible"] is True

    after = finance.get(ADJUSTMENTS_URL, {"format": "json", "reference": order_ref}).json()
    assert after["exceptions"] == []
    assert after["balances_by_order"][0]["unresolved_refund"] is False
    assert len(after["entries"]) == 1
    entry = after["entries"][0]
    assert entry["channel"] == "cash"
    assert entry["cash"] == "-30.00"
    assert entry["processor"] == "0.00"
    assert entry["restaurant"] == "-27.00"
    assert entry["platform"] == "-3.00"
    assert entry["commission"] == "-3.00"
    assert entry["clearance"] == {
        "cash_verified": True,
        "provider_verified": False,
        "disputed": False,
    }
    assert entry["payout_eligible"] is True
    assert entry["hold_reason"] == ""
    assert [ev["status"] for ev in entry["history"]] == [
        "pending",
        "failed",
        "pending",
        "completed",
    ]
    assert [ev["evidence"] for ev in entry["history"]] == [
        "Photo-1",
        "No answer",
        "Customer reachable",
        "Slip-77",
    ]
    assert after["breakdown_by_currency"]["ILS"]["cash_reimbursements"]["cash"] == "-30.00"
    assert after["breakdown_by_currency"]["ILS"]["processor_refunds"]["processor"] == "0.00"
    assert after["balances_by_order"][0]["remaining_refundable"] == "70.00"


def test_processor_refund_timeout_holds_exception_until_reconciled(settings, seeded):
    finance, _, grant = finance_staff_client()
    ops, _, ops_grant = staff_cookie_client("ops-95@example.test", operations=True)
    _approve_terms(finance, grant, seeded, commission_rate_percent="10.00")
    journey = deliver_order_via_http(
        settings, seeded, payment_method="electronic", mode="merchant", price="100.00", fee="0.00"
    )
    order_ref = journey["order"]["reference"]
    _verify_provider_via_http(order_ref, currency="ILS", amount="100.00")
    before_sale = _ledger_order(finance, order_ref)["entries"][0]
    assert before_sale["clearance"] == {
        "cash_verified": False,
        "provider_verified": True,
        "disputed": False,
    }
    assert before_sale["payout_eligible"] is True

    settings.SIMULATOR_REFUND_OUTCOME = "timeout"
    timed = post_json(
        finance,
        REFUNDS_URL,
        {
            "grant_id": grant.pk,
            "reference": order_ref,
            "claim": "RF-TIMEOUT",
            "amount": "40.00",
            "reason": "Late delivery",
            "evidence": "Case-99",
        },
    )
    assert timed.status_code == 200, timed.content
    pending_sale = _ledger_order(finance, order_ref)["entries"][0]
    assert pending_sale["clearance"] == {
        "cash_verified": False,
        "provider_verified": False,
        "disputed": False,
    }
    assert pending_sale["payout_eligible"] is False
    assert pending_sale["hold_reason"] == "unresolved_refund"

    pending_data = finance.get(ADJUSTMENTS_URL, {"format": "json", "reference": order_ref}).json()
    assert pending_data["entries"] == []
    assert len(pending_data["exceptions"]) == 1
    assert pending_data["exceptions"][0]["type"] == "unresolved_processor_refund"
    assert pending_data["exceptions"][0]["status"] == "pending"
    assert pending_data["exceptions"][0]["provider_status"] == "completed"
    assert pending_data["exceptions"][0]["payout_eligible"] is False
    assert pending_data["exceptions"][0]["hold_reason"] == "unresolved_refund"
    assert pending_data["balances_by_order"][0]["unresolved_refund"] is True

    # Reconciling resolves the pending reversal and posts exactly one balanced refund entry.
    reconciled = post_json(
        ops,
        PAYMENTS_CONSOLE_URL,
        {
            "grant_id": ops_grant.pk,
            "reference": order_ref,
            "evidence": "Processor batch 12",
            "resolution": "Confirm timed-out refund",
        },
    )
    assert reconciled.status_code == 200, reconciled.content

    # Replaying the same refund claim must stay idempotent.
    assert (
        post_json(
            finance,
            REFUNDS_URL,
            {
                "grant_id": grant.pk,
                "reference": order_ref,
                "claim": "RF-TIMEOUT",
                "amount": "40.00",
                "reason": "Late delivery",
                "evidence": "Case-99",
            },
        ).status_code
        == 200
    )
    done_sale = next(
        entry for entry in _ledger_order(finance, order_ref)["entries"] if entry["kind"] == "sale"
    )
    assert done_sale["clearance"] == {
        "cash_verified": False,
        "provider_verified": False,
        "disputed": False,
    }
    assert done_sale["payout_eligible"] is False
    assert done_sale["hold_reason"] == "provider_unverified"

    done_data = finance.get(ADJUSTMENTS_URL, {"format": "json", "reference": order_ref}).json()
    assert done_data["exceptions"] == []
    assert done_data["balances_by_order"][0]["unresolved_refund"] is False
    assert len(done_data["entries"]) == 1
    entry = done_data["entries"][0]
    assert entry["processor"] == "-40.00"
    assert entry["restaurant"] == "-36.00"
    assert entry["platform"] == "-4.00"
    assert [ev["status"] for ev in entry["history"]] == ["pending", "completed"]


def test_staff_adjustment_reallocation_discrepancy_idempotency_and_guards(settings, seeded):
    finance, _, grant = finance_staff_client()
    _approve_terms(finance, grant, seeded, commission_rate_percent="10.00")
    journey = deliver_order_via_http(
        settings,
        seeded,
        payment_method="cash_on_delivery",
        mode="merchant",
        price="100.00",
        fee="0.00",
    )
    order_ref = journey["order"]["reference"]
    _verify_cash_handover_via_http(order_ref, currency="ILS", amount="100.00")
    sale_entry = _ledger_order(finance, order_ref)["entries"][0]
    assert sale_entry["kind"] == "sale"
    assert sale_entry["clearance"] == {
        "cash_verified": True,
        "provider_verified": False,
        "disputed": False,
    }
    assert sale_entry["payout_eligible"] is True
    sale_id = sale_entry["id"]

    base = {
        "grant_id": grant.pk,
        "reference": order_ref,
        "adjustment_ref": "ADJ-COMM-1",
        "original_id": sale_id,
        "cash": "0.00",
        "processor": "0.00",
        "restaurant": "-10.00",
        "platform": "10.00",
        "driver_amount": "0.00",
        "commission": "10.00",
        "reason": "Commission correction",
        "evidence": "Contract addendum 4",
    }

    # Unbalanced and zero-value adjustments rejected.
    assert post_json(finance, ADJUSTMENTS_URL, {**base, "platform": "9.00"}).status_code == 400
    assert (
        post_json(
            finance,
            ADJUSTMENTS_URL,
            {
                **base,
                "restaurant": "0.00",
                "platform": "0.00",
                "commission": "0.00",
            },
        ).status_code
        == 400
    )

    # Balanced reallocation created (201), exact retry acknowledged (200), conflict rejected (409).
    for source in ("processor", "cash"):
        fabricated = {**base, source: "100.00", "restaurant": "90.00"}
        assert post_json(finance, ADJUSTMENTS_URL, fabricated).status_code == 409

    created = post_json(finance, ADJUSTMENTS_URL, base)
    assert created.status_code == 201, created.content
    assert created.json()["duplicate"] is False
    assert created.json()["adjustment"]["original_id"] == sale_id
    assert created.json()["adjustment"]["channel"] == "adjustment"

    retried = post_json(finance, ADJUSTMENTS_URL, base)
    assert retried.status_code == 200, retried.content
    assert retried.json()["duplicate"] is True

    conflict = post_json(finance, ADJUSTMENTS_URL, {**base, "reason": "Tampered"})
    assert conflict.status_code == 409

    # Excess cumulative cash reversal blocked.
    excess = post_json(
        finance,
        ADJUSTMENTS_URL,
        {
            **base,
            "adjustment_ref": "ADJ-EXCESS",
            "cash": "-100.01",
            "restaurant": "-100.01",
            "platform": "0.00",
            "commission": "0.00",
        },
    )
    assert excess.status_code == 409

    # Non-JSON legacy HTML form POST returns 410 without mutating DB; JSON POST records adjustment.
    disc_payload = {
        **base,
        "adjustment_ref": "ADJ-CASH-DISC",
        "cash": "-5.00",
        "restaurant": "-5.00",
        "platform": "0.00",
        "commission": "0.00",
        "reason": "Short cash handover",
        "evidence": "Vault log 8",
    }
    retired_disc = finance.post(ADJUSTMENTS_URL, disc_payload)
    assert retired_disc.status_code == 410
    assert retired_disc.json() == {"error": "legacy_html_retired"}
    assert "no-store" in retired_disc["Cache-Control"]
    disc = post_json(finance, ADJUSTMENTS_URL, disc_payload)
    assert disc.status_code == 201

    # Staff adjustments never mutate clearance or dispute flags.
    after_ledger = _ledger_order(finance, order_ref)
    assert len(after_ledger["entries"]) == 3
    assert all(
        entry["clearance"] == {"cash_verified": True, "provider_verified": False, "disputed": False}
        and entry["payout_eligible"] is True
        for entry in after_ledger["entries"]
    )

    data = finance.get(ADJUSTMENTS_URL, {"format": "json", "reference": order_ref}).json()
    assert len(data["entries"]) == 2
    assert data["breakdown_by_currency"]["ILS"]["staff_adjustments"] == {
        "cash": "-5.00",
        "processor": "0.00",
        "restaurant": "-15.00",
        "platform": "10.00",
        "driver_amount": "0.00",
        "commission": "10.00",
    }
    (bal,) = data["balances_by_order"]
    assert bal["net_balance"] == {
        "cash": "95.00",
        "processor": "0.00",
        "restaurant": "75.00",
        "platform": "20.00",
        "driver_amount": "0.00",
        "commission": "20.00",
    }


def test_auth_rbac_bilingual_utc_window_and_prior_period_correction(settings, seeded):
    settings.CATALOG_CURRENCIES = ["ILS", "USD"]
    assert Client().get(ADJUSTMENTS_URL).status_code == 401
    assert Client().get(ADJUSTMENTS_URL, {"format": "json"}).status_code == 401
    assert post_json(Client(), ADJUSTMENTS_URL, {}).status_code == 401

    customer, _, _ = staff_cookie_client("cust-95@example.test", role="customer")
    owner, _, _ = staff_cookie_client(
        "owner-95@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    ops, _, ops_grant = staff_cookie_client("ops-auth-95@example.test", operations=True)
    support, _, _ = staff_cookie_client("sup-95@example.test", support=True)
    admin, _, _ = staff_cookie_client("adm-95@example.test", can_manage=True)
    no_mfa, _, _ = finance_staff_client("nomfa-95@example.test", mfa=False)
    native, _, _, native_headers = staff_cookie_client(
        "nat-95@example.test", finance=True, native=True
    )
    for client in (customer, owner, ops, support, admin, no_mfa):
        assert client.get(ADJUSTMENTS_URL).status_code == 403
        assert client.get(ADJUSTMENTS_URL, {"format": "json"}).status_code == 403
        assert post_json(client, ADJUSTMENTS_URL, {}).status_code == 403
    assert native.get(ADJUSTMENTS_URL, **native_headers).status_code == 403
    assert (
        native.post(
            ADJUSTMENTS_URL, {}, content_type="application/json", **native_headers
        ).status_code
        == 403
    )

    fin_en, _, grant = finance_staff_client("fin-en-95@example.test", language="en")
    fin_ar, _, _ = finance_staff_client("fin-ar-95@example.test", language="ar")

    # Wrong grant_id rejected even on valid MFA finance session.
    assert post_json(fin_en, ADJUSTMENTS_URL, {"grant_id": ops_grant.pk}).status_code == 403

    # Query param validation.
    for params in (
        {"format": "xml"},
        {"currency": "ils"},
        {"kind": "sale"},
        {"start": "not-a-date"},
        {"start": "2026-12-10", "end": "2026-12-10"},
        {"start": "2026-12-11", "end": "2026-12-10"},
        {"start": "2026-12-10T00:00:00"},
        {"order_id": "bad"},
        {"restaurant_id": "bad"},
        {"reference": "X" * 25},
        [("currency", "ILS"), ("currency", "USD")],
    ):
        assert fin_en.get(ADJUSTMENTS_URL, params).status_code == 400, params

    _approve_terms(fin_en, grant, seeded, commission_rate_percent="10.00")
    journey = deliver_order_via_http(
        settings, seeded, payment_method="electronic", mode="merchant", price="100.00", fee="0.00"
    )
    order_ref = journey["order"]["reference"]
    t_split = timezone.now()
    assert (
        post_json(
            fin_en,
            REFUNDS_URL,
            {
                "grant_id": grant.pk,
                "reference": order_ref,
                "claim": "RF-LATE-1",
                "amount": "20.00",
                "reason": "Post-period refund",
                "evidence": "Late-1",
            },
        ).status_code
        == 200
    )
    t_after = timezone.now() + timedelta(seconds=1)

    late_data = fin_en.get(
        ADJUSTMENTS_URL,
        {
            "format": "json",
            "reference": order_ref,
            "start": t_split.isoformat(),
            "end": t_after.isoformat(),
            "currency": "ILS",
        },
    ).json()
    assert len(late_data["entries"]) == 1
    assert late_data["entries"][0]["prior_period_correction"] is True
    posted_at = late_data["entries"][0]["posted_at"]

    # Exclusive end boundary excludes the refund posted exactly at end.
    excl = fin_en.get(
        ADJUSTMENTS_URL,
        {"format": "json", "reference": order_ref, "end": posted_at},
    ).json()
    assert excl["entries"] == []

    # Inclusive start boundary includes the refund posted exactly at start.
    incl = fin_en.get(
        ADJUSTMENTS_URL,
        {"format": "json", "reference": order_ref, "start": posted_at},
    ).json()
    assert len(incl["entries"]) == 1

    html_en = fin_en.get(ADJUSTMENTS_URL, {"reference": order_ref})
    assert html_en.status_code == 302
    assert html_en["Location"] == f"/admin/finance/adjustments?reference={order_ref}"
    assert "no-store" in html_en["Cache-Control"]

    html_ar = fin_ar.get(ADJUSTMENTS_URL, {"reference": order_ref})
    assert html_ar.status_code == 302
    assert html_ar["Location"] == f"/admin/finance/adjustments?reference={order_ref}"


@pytest.mark.parametrize("timeout_first", [False, True])
def test_pre_delivery_reversal_shows_zero_earnings_impact_and_holds_when_pending(
    settings, seeded, timeout_first
):
    finance, _, grant = finance_staff_client()
    ops, _, ops_grant = staff_cookie_client("ops-pre-95@example.test", operations=True)
    _approve_terms(finance, grant, seeded, commission_rate_percent="10.00")
    enable_payment_simulator(settings, currency="ILS")
    settings.DASHBOARD_ROLLOUT_GROUPS = "payment_simulator"
    _, item = setup_delivery_and_item(seeded, price="100.00", fee="0.00", mode="merchant")
    customer_client, _, address = make_customer("pre-cancel@example.test")
    order_data = place_order_http(
        customer_client, seeded, item, address=address, payment_method="electronic"
    )
    assert (
        post_json(Client(), f"{order_data['payment_url']}/session", {"action": "approve"}).status_code
        == 200
    )
    order_ref = order_data["reference"]

    if timeout_first:
        settings.SIMULATOR_REFUND_OUTCOME = "timeout"

    cancelled = post_json(
        customer_client, f"{ORDERS_URL}/{order_data['id']}/cancel", {"reason": "Changed mind"}
    )
    assert cancelled.status_code == 200, cancelled.content

    if timeout_first:
        mid = finance.get(ADJUSTMENTS_URL, {"format": "json", "reference": order_ref}).json()
        assert mid["entries"] == []
        assert mid["pre_delivery_reversals"] == []
        assert len(mid["exceptions"]) == 1
        assert mid["exceptions"][0]["type"] == "unresolved_processor_refund"
        assert mid["exceptions"][0]["payout_eligible"] is False
        assert mid["balances_by_order"][0]["unresolved_refund"] is True

        assert (
            post_json(
                ops,
                PAYMENTS_CONSOLE_URL,
                {
                    "grant_id": ops_grant.pk,
                    "reference": order_ref,
                    "evidence": "Gateway log 4",
                    "resolution": "Confirm pre-delivery reversal",
                },
            ).status_code
            == 200
        )

    after = finance.get(ADJUSTMENTS_URL, {"format": "json", "reference": order_ref}).json()
    assert after["entries"] == []
    assert after["exceptions"] == []
    assert after["balances_by_order"][0]["unresolved_refund"] is False
    assert len(after["pre_delivery_reversals"]) == 1
    rev = after["pre_delivery_reversals"][0]
    assert rev["type"] == "pre_delivery_reversal"
    assert rev["amount"] == "100.00"
    assert rev["earnings_impact"] == "0.00"
    assert rev["status"] == "completed"

    ledger_data = finance.get(LEDGER_CONSOLE_URL, {"format": "json", "reference": order_ref}).json()
    assert ledger_data["entries"] == []
