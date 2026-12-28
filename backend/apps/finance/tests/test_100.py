"""Payout recording and reconciliation at the authenticated HTTP boundary."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch

import pytest
from django.db import connections
from django.utils import timezone

from apps.catalog.tests import conftest

from .fixtures import approve_terms_via_http, finance_staff_client, post_json, staff_cookie_client
from .journeys import deliver_order_via_http, use_fast_hasher
from .test_99 import BATCHES_URL, _record_handover_http, _today_window

seeded = conftest.seeded
PAYOUTS = "/api/v1/staff/console/payouts"
CASH = "/api/v1/staff/cash-reimbursements/actions"


def _post(staff, data, url=PAYOUTS):
    client, _, grant = staff
    return post_json(client, url, {"grant_id": grant.pk, **data})


@pytest.fixture
def team(settings, seeded):
    use_fast_hasher(settings)
    finance = finance_staff_client()
    approve_terms_via_http(finance[0], finance[2], seeded)
    return {
        "finance": finance,
        **{
            role: staff_cookie_client(f"{role}@example.test", **{role: True})
            for role in (
                "cashier",
                "settlement_prepare",
                "settlement_review",
                "payout_record",
                "payout_reconcile",
            )
        },
    }


def _sale(settings, restaurant, team):
    sale = deliver_order_via_http(settings, restaurant, payment_method="cash_on_delivery")
    ref = sale["order"]["reference"]
    cashier, _, grant = team["cashier"]
    _record_handover_http(cashier, grant, ref, "100.00", ref=f"VAULT-{ref}")
    return ref


def _prepare(restaurant, team):
    start, end = _today_window()
    response = _post(
        team["settlement_prepare"],
        {
            "action": "prepare",
            "beneficiary_type": "restaurant",
            "beneficiary_id": str(restaurant.pk),
            "currency": "ILS",
            "start": start,
            "end": end,
        },
        BATCHES_URL,
    )
    assert response.status_code == 201, response.content
    return response.json()["batch"]


def _approve(team, batch):
    response = _post(
        team["settlement_review"],
        {
            "action": "approve",
            "batch_id": batch["id"],
            "revision": batch["revision"],
        },
        BATCHES_URL,
    )
    assert response.status_code == 200, response.content


def _record(batch, reference="BANK-100"):
    return {
        "action": "record",
        "batch_id": batch["id"],
        "reference": reference,
        "evidence": "receipt-1",
    }


def _listing(team):
    return team["payout_reconcile"][0].get(PAYOUTS, {"format": "json"}).json()


@pytest.mark.django_db
def test_payout_requires_approval_and_separate_permissions(settings, seeded, team):
    _sale(settings, seeded, team)
    batch = _prepare(seeded, team)
    record = _record(batch)
    recorder = team["payout_record"]
    auditor = team["payout_reconcile"]
    assert team["finance"][0].get(PAYOUTS).status_code == 403
    assert _post(recorder, record).status_code == 409
    _approve(team, batch)
    assert _listing(team)["batches"][0]["outstanding"] == "90.00"
    assert _post(auditor, record).status_code == 403
    assert _post(recorder, {**record, "evidence": " "}).status_code == 400
    assert _post(recorder, record).status_code == 201
    assert _post(recorder, record).status_code == 200
    assert _post(recorder, _record(batch, "BANK-OTHER")).status_code == 409
    (row,) = _listing(team)["batches"]
    assert row["recorded"] == "90.00" and row["outstanding"] == "0.00"
    check = {**record, "action": "reconcile", "amount": "89.00", "evidence": "bank statement"}
    assert _post(recorder, check).status_code == 403
    assert _post(auditor, check).status_code == 200
    (row,) = _listing(team)["batches"]
    assert row["discrepancy"] and row["reconciled"] == "0.00"
    fixed = {**check, "amount": "90.00", "evidence": "corrected statement"}
    assert _post(auditor, fixed).status_code == 200
    assert _post(auditor, fixed).status_code == 200
    assert _post(auditor, check).status_code == 409
    (row,) = _listing(team)["batches"]
    assert not row["discrepancy"] and row["reconciled"] == "90.00"
    assert [check["amount"] for check in row["checks"]] == ["89.00", "90.00"]
    assert auditor[0].get(PAYOUTS).status_code == 302
    assert auditor[0].get(PAYOUTS)["Location"] == "/admin/finance/settlements/payouts"
    assert "no-store" in auditor[0].get(PAYOUTS)["Cache-Control"]


@pytest.mark.django_db(transaction=True)
def test_racing_recorders_and_reference_reuse(settings, seeded, team):
    _sale(settings, seeded, team)
    batch = _prepare(seeded, team)
    _approve(team, batch)
    barrier = Barrier(2)
    other = staff_cookie_client("second@example.test", payout_record=True)

    def submit(staff):
        try:
            barrier.wait(timeout=10)
            return _post(staff, _record(batch)).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = sorted(pool.map(submit, [team["payout_record"], other]))
    assert results in ([200, 201], [201, 409])
    assert [row["recorded"] for row in _listing(team)["batches"]] == ["90.00"]
    _sale(settings, seeded, team)
    second = _prepare(seeded, team)
    _approve(team, second)
    assert _post(other, _record(second)).status_code == 409


@pytest.mark.django_db
def test_paid_history_survives_partial_refund_in_next_period(settings, seeded, team):
    ref = _sale(settings, seeded, team)
    first = _prepare(seeded, team)
    _approve(team, first)
    assert _post(team["payout_record"], _record(first)).status_code == 201
    original = _listing(team)["batches"][0]
    admin, _, _ = staff_cookie_client("director@example.test", can_manage=True)
    report = admin.get("/api/v1/staff/console/performance", {"format": "json"}).json()
    assert report["totals_by_currency"]["ILS"]["outstanding_balance"] == "0.00"
    finance, _, grant = team["finance"]
    claim = {"grant_id": grant.pk, "claim": "LATE-100", "evidence": "Receipt 100"}
    tomorrow = timezone.now() + timedelta(days=1)
    with patch("django.utils.timezone.now", return_value=tomorrow):
        assert (
            post_json(
                finance,
                CASH,
                {
                    **claim,
                    "action": "approve",
                    "reference": ref,
                    "reason": "Missing item",
                    "amount": "20.00",
                },
            ).status_code
            == 200
        )
        assert post_json(finance, CASH, {**claim, "action": "complete", "revision": 1}).status_code == 200
        start, end = _today_window()
        negative = _post(
            team["settlement_prepare"],
            {
                "action": "prepare",
                "beneficiary_type": "restaurant",
                "beneficiary_id": str(seeded.pk),
                "currency": "ILS",
                "start": start,
                "end": end,
            },
            BATCHES_URL,
        )
        assert negative.status_code == 409
        _sale(settings, seeded, team)
        second = _prepare(seeded, team)
        assert second["total_amount"] == "72.00"
        correction = next(item for item in second["items"] if item["kind"] == "refund")
        assert correction["amount"] == "-18.00"
        assert correction["original_batch_id"] == first["id"]
        _sale(settings, seeded, team)
        third = _prepare(seeded, team)
        premature = _post(
            team["settlement_review"],
            {"action": "approve", "batch_id": third["id"], "revision": 1},
            BATCHES_URL,
        )
        assert premature.status_code == 409
        assert _listing(team)["batches"] == [original]
        _approve(team, second)
        assert _post(team["payout_record"], _record(second, "BANK-101")).status_code == 201
        _approve(team, third)


@pytest.mark.django_db
def test_unpaid_approved_batch_can_be_returned_when_refund_invalidates_it(settings, seeded, team):
    reference = _sale(settings, seeded, team)
    batch = _prepare(seeded, team)
    _approve(team, batch)
    finance, _, grant = team["finance"]
    claim = {"grant_id": grant.pk, "claim": "INVALIDATE", "evidence": "Check"}
    assert (
        post_json(
            finance,
            CASH,
            {
                **claim,
                "action": "approve",
                "reference": reference,
                "reason": "Missing item",
                "amount": "5.00",
            },
        ).status_code
        == 200
    )
    assert _post(team["payout_record"], _record(batch)).status_code == 409
    result = _post(
        team["settlement_review"],
        {
            "action": "return",
            "reason": "Pending correction",
            "batch_id": batch["id"],
            "revision": 2,
        },
        BATCHES_URL,
    )
    assert result.status_code == 200
    assert result.json()["batch"]["status"] == "returned"
    assert post_json(finance, CASH, {**claim, "action": "complete", "revision": 1}).status_code == 200
    corrected = _prepare(seeded, team)
    assert corrected["total_amount"] == "85.50"
