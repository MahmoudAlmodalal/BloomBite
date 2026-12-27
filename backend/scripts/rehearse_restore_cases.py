"""Explicitly run by scripts.rehearse_restore, never the normal Django suite."""

import json
from time import monotonic

import pytest
from django.test import Client

from apps.accounts.tests.test_addresses import post
from apps.finance.tests import test_100 as payouts
from apps.orders.tests import test_hosted
from apps.orders.tests.test_placement import ORDERS
from scripts.rehearse_restore import restored_copy

devices = test_hosted.devices
seeded = test_hosted.seeded
checkout = test_hosted.checkout
simulator = test_hosted.simulator
payment = test_hosted.payment
kitchen = test_hosted.kitchen
team = payouts.team


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("method", ["cash_on_delivery", "electronic"])
def test_retry_after_restore(devices, payment, kitchen, method):
    web, native = devices
    submission = {**payment, "payment_method": method}
    original = post(web, ORDERS, **submission)
    assert original.status_code == 201
    receipt = original.json()
    reference = receipt["reference"]
    detail = f"{ORDERS}/{receipt['id']}"
    if method == "electronic":
        url = receipt["payment_url"]
        assert Client().post(url, {"action": "delay"}).status_code == 200
        assert kitchen() == []
    before = native.get(detail).json()
    assert before["total"] == "107.50"
    started = monotonic()
    with restored_copy() as report:
        assert native.get("/health/ready").json() == {"ready": True}
        assert native.get(detail).json() == before
        replay = post(web, ORDERS, **submission)
        assert replay.status_code == 200
        assert replay.json()["replayed"] is True
        assert replay.json()["reference"] == reference
        if method == "electronic":
            assert test_hosted.callback(url).status_code == 200
            assert test_hosted.callback(url).status_code == 200
        after = native.get(detail).json()
        assert after["order_status"] == "awaiting_acceptance"
        assert after["payment_status"] == ("paid" if method == "electronic" else "cash_due")
        assert [row["reference"] for row in kitchen()] == [reference]
        assert [row["reference"] for row in web.get(ORDERS).json()["orders"]] == [reference]
    assert native.get(detail).json() == before
    print(json.dumps(dict(report, method=method, seconds=round(monotonic() - started, 2))))


@pytest.mark.django_db(transaction=True)
def test_reversal_after_restore(devices, payment, checkout, kitchen):
    web, native = devices
    receipt = post(web, ORDERS, **payment).json()
    url = receipt["payment_url"]
    assert Client().post(url, {"action": "delay"}).status_code == 200
    option = checkout[2]
    option.enabled = False
    option.save(update_fields=["enabled"])
    assert test_hosted.callback(url).status_code == 200
    detail = f"{ORDERS}/{receipt['id']}"
    before = native.get(detail).json()
    assert before["payment_status"] == "refunded"
    assert len(before["returns"]) == 1
    started = monotonic()
    with restored_copy() as report:
        assert test_hosted.callback(url).status_code == 200
        assert native.get(detail).json() == before
        assert kitchen() == []
    print(json.dumps(dict(report, method="reversal", seconds=round(monotonic() - started, 2))))


@pytest.mark.django_db(transaction=True)
def test_bank_transfer_after_restore(settings, seeded, team):
    payouts._sale(settings, seeded, team)
    batch = payouts._prepare(seeded, team)
    payouts._approve(team, batch)
    record = payouts._record(batch)
    recorder = team["payout_record"]
    assert payouts._post(recorder, record).status_code == 201
    before = payouts._listing(team)
    started = monotonic()
    with restored_copy() as report:
        assert payouts._post(recorder, record).status_code == 200
        assert payouts._listing(team) == before
        check = {**record, "action": "reconcile", "amount": "90.00", "evidence": "test statement"}
        for _ in range(2):
            assert payouts._post(team["payout_reconcile"], check).status_code == 200
        (row,) = payouts._listing(team)["batches"]
        assert row["recorded"] == row["reconciled"] == "90.00"
        assert row["outstanding"] == "0.00"
        assert len(row["checks"]) == 1
    assert payouts._listing(team) == before
    print(json.dumps(dict(report, method="payout", seconds=round(monotonic() - started, 2))))
