import hmac
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch

import pytest
from django.db import close_old_connections
from django.test import Client
from django.utils import timezone

from apps.accounts.tests.test_addresses import post
from apps.orders.tests import test_placement
from apps.orders.tests.test_kitchen_queue import ORDERS_URL, _make_user, _native_session
from apps.orders.tests.test_placement import ORDERS, REVIEW

devices = test_placement.devices
checkout = test_placement.checkout
seeded = test_placement.seeded
simulator = test_placement.simulator


@pytest.fixture
def payment(devices, checkout, simulator):
    quote = post(devices[0], REVIEW, quote_id=checkout[0]["quote_id"]).json()
    return {"quote_id": quote["quote_id"], "payment_method": "electronic", "submission_key": "pay"}


@pytest.fixture
def kitchen(seeded):
    worker = _make_user("cook@example.test")
    grant = worker.grants.create(role="restaurant", restaurant=seeded, member_role="kitchen")
    client, headers = _native_session(worker, grant)
    return lambda: client.get(ORDERS_URL, {"grant_id": grant.pk}, **headers).json()["orders"]


def test_hosted_checkout_uses_snapshot_and_releases_once(devices, payment, kitchen):
    web, phone = devices
    order = post(web, ORDERS, **payment).json()
    url = order["payment_url"]
    assert kitchen() == []
    assert b"107.50 ILS" in Client().get(url).content
    receipt = f"{ORDERS}/{order['id']}"
    assert phone.get(receipt + "?success=1").json()["payment_status"] == "pending_payment"
    assert Client().post(url, {"action": "approve"}).status_code == 200
    paid = phone.get(receipt).json()
    assert paid["payment_status"] == "paid"
    assert paid["acceptance_deadline_at"]
    assert paid["order_status"] == "awaiting_acceptance"
    assert [row["reference"] for row in kitchen()] == [order["reference"]]


def callback(url, *, key=b"test-only", amount="107.50", currency="ILS", status="paid"):
    body = json.dumps(
        {"attempt_id": url.split("/")[-1], "amount": amount, "currency": currency, "status": status}
    ).encode()
    return Client().post(
        "/api/v1/payments/callback",
        body,
        content_type="application/json",
        HTTP_X_PAYMENT_SIGNATURE=hmac.digest(key, body, "sha256").hex(),
    )


def test_callback_needs_signature_matching_totals_and_provider_confirmation(
    devices, payment, kitchen
):
    web, phone = devices
    order = post(web, ORDERS, **payment).json()
    url = order["payment_url"]
    assert callback(url).status_code == 409
    assert Client().post(url, {"action": "delay"}).status_code == 200
    assert callback(url, key=b"wrong").status_code == 403
    assert callback(url, amount="10.00").status_code == 409
    assert callback(url, currency="EUR").status_code == 409
    assert kitchen() == []
    assert callback(url).status_code == 200
    receipt = f"{ORDERS}/{order['id']}"
    paid = phone.get(receipt).json()
    assert paid["payment_status"] == "paid"
    assert callback(url).status_code == 200
    assert callback(url, status="pending").status_code == 200
    assert callback(url, status="failed").status_code == 409
    assert Client().post(url, {"action": "decline"}).status_code == 200
    assert phone.get(receipt).json() == paid
    assert b"Net: 107.50 ILS" in Client().get(url).content
    assert [row["reference"] for row in kitchen()] == [order["reference"]]


@pytest.mark.django_db(transaction=True)
def test_simultaneous_approvals_create_one_capture_and_release(devices, payment, kitchen):
    web, phone = devices
    order = post(web, ORDERS, **payment).json()
    url = order["payment_url"]
    barrier = Barrier(2)

    def approve(_):
        close_old_connections()
        try:
            barrier.wait(timeout=10)
            return Client().post(url, {"action": "approve"}).status_code
        finally:
            close_old_connections()

    with ThreadPoolExecutor(2) as pool:
        assert list(pool.map(approve, range(2))) == [200, 200]
    receipt = phone.get(f"{ORDERS}/{order['id']}").json()
    assert [event["event_type"] for event in receipt["timeline"]] == ["placed", "payment_confirmed"]
    assert [row["reference"] for row in kitchen()] == [order["reference"]]
    assert b"Net: 107.50 ILS" in Client().get(url).content
