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


def _sim_get(url):
    return Client().get(url + "/session")


def _sim_post(url, action):
    return Client().post(url + "/session", {"action": action}, content_type="application/json")


def test_hosted_checkout_uses_snapshot_and_releases_once(devices, payment, kitchen):
    web, phone = devices
    order = post(web, ORDERS, **payment).json()
    url = order["payment_url"]
    assert kitchen() == []
    legacy_get = Client().get(url)
    assert legacy_get.status_code == 410
    assert legacy_get.json() == {"error": "legacy_html_retired"}
    assert "no-store" in legacy_get["Cache-Control"]
    legacy_post = Client().post(url, {"action": "approve"})
    assert legacy_post.status_code == 410
    assert legacy_post.json() == {"error": "legacy_html_retired"}
    assert "no-store" in legacy_post["Cache-Control"]
    snapshot = _sim_get(url).json()
    assert f"{snapshot['amount']} {snapshot['currency']}" == "107.50 ILS"
    receipt = f"{ORDERS}/{order['id']}"
    assert phone.get(receipt + "?success=1").json()["payment_status"] == "pending_payment"
    assert _sim_post(url, "approve").status_code == 200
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
    assert _sim_post(url, "delay").status_code == 200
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
    assert _sim_post(url, "decline").status_code == 200
    assert phone.get(receipt).json() == paid
    assert _sim_get(url).json()["net"] == "107.50"
    assert [row["reference"] for row in kitchen()] == [order["reference"]]


def test_abandonment_timeout_and_delayed_success_preserve_single_order(devices, payment, kitchen):
    web, phone = devices
    order = post(web, ORDERS, **payment).json()
    url = order["payment_url"]
    endpoint = f"{ORDERS}/{order['id']}/payment"
    assert post(phone, endpoint).json()["order"]["payment_url"] == url
    assert _sim_post(url, "timeout").status_code == 200
    assert post(phone, endpoint).json()["order"]["payment_status"] == "pending_payment"
    assert (
        post(phone, endpoint, payment_method="cash_on_delivery", submission_key="early").status_code
        == 409
    )
    assert (
        post(web, endpoint, payment_method="electronic", submission_key="again").status_code == 409
    )
    assert kitchen() == []
    assert _sim_post(url, "delay").status_code == 200
    assert post(phone, endpoint).json()["order"]["payment_status"] == "paid"
    assert [row["reference"] for row in kitchen()] == [order["reference"]]


def race(devices, endpoint, payload):
    barrier = Barrier(2)

    def submit(client):
        close_old_connections()
        try:
            barrier.wait(timeout=10)
            return post(client, endpoint, **payload)
        finally:
            close_old_connections()

    with ThreadPoolExecutor(2) as pool:
        return list(pool.map(submit, devices))


@pytest.mark.django_db(transaction=True)
def test_concurrent_retry_after_decline_then_cash_switch(devices, payment, kitchen):
    web, phone = devices
    responses = race(devices, ORDERS, payment)
    assert sorted(r.status_code for r in responses) == [200, 201]
    order = responses[0].json()
    url = order["payment_url"]
    assert responses[1].json()["payment_url"] == url
    endpoint = f"{ORDERS}/{order['id']}/payment"
    assert _sim_post(url, "decline").status_code == 200
    failed = post(phone, endpoint).json()["order"]
    assert failed["payment_status"] == "failed"
    assert failed["payment_methods"] == ["cash_on_delivery", "electronic"]
    replacement = {"payment_method": "electronic", "submission_key": "new"}
    retries = race(devices, endpoint, replacement)
    assert [r.status_code for r in retries] == [200, 200], [r.json().get("error") for r in retries]
    new_url = retries[0].json()["order"]["payment_url"]
    assert retries[1].json()["order"]["payment_url"] == new_url != url
    assert kitchen() == []
    assert _sim_post(new_url, "decline").status_code == 200
    assert post(web, endpoint, **replacement).json()["order"]["payment_status"] == "failed"
    assert (
        post(web, endpoint, payment_method="cash_on_delivery", submission_key="new").status_code
        == 409
    )
    cash = {"payment_method": "cash_on_delivery", "submission_key": "cash"}
    for response in race(devices, endpoint, cash):
        assert response.status_code == 200
        switched = response.json()["order"]
        assert switched["payment_status"] == "cash_due"
        assert switched["reference"] == order["reference"]
        assert switched["lines"] == order["lines"]
    assert _sim_post(url, "approve").status_code == 200
    assert _sim_get(url).json()["net"] == "0.00"
    assert _sim_get(new_url).json()["net"] == "0.00"
    assert len(phone.get(ORDERS).json()["orders"]) == 1
    assert [row["reference"] for row in kitchen()] == [order["reference"]]


def test_attempt_replaced_in_same_clock_tick_is_the_one_settled(devices, payment, kitchen):
    web, phone = devices
    with patch("django.utils.timezone.now", return_value=timezone.now()):
        initial = post(web, ORDERS, **payment).json()
        _sim_post(initial["payment_url"], "decline")
        endpoint = f"{ORDERS}/{initial['id']}/payment"
        retry = post(phone, endpoint, submission_key="retry", payment_method="electronic")
        url = retry.json()["order"]["payment_url"]
        assert url != initial["payment_url"]
        assert _sim_post(url, "approve").status_code == 200
        assert post(web, endpoint).json()["order"]["payment_status"] == "paid"
        assert len(kitchen()) == 1


def test_expired_payment_stays_out_of_kitchen_and_reverses_late_capture(devices, payment, kitchen):
    web, phone = devices
    order = post(web, ORDERS, **payment).json()
    url = order["payment_url"]
    receipt = f"{ORDERS}/{order['id']}"
    with patch("django.utils.timezone.now", return_value=timezone.now() + timedelta(minutes=11)):
        expired = post(phone, receipt + "/payment").json()["order"]
        assert expired["order_status"] == "expired"
        assert "payment_url" not in expired
        assert _sim_post(url, "approve").status_code == 200
    late = web.get(receipt).json()
    assert late["order_status"] == "expired"
    assert late["payment_status"] == "refunded"
    assert late["acceptance_deadline_at"] is None
    assert kitchen() == []
    assert _sim_get(url).json()["net"] == "0.00"


def test_delivery_coverage_removed_before_callback_reverses_charge(
    devices, payment, checkout, kitchen
):
    web, phone = devices
    order = post(web, ORDERS, **payment).json()
    url = order["payment_url"]
    assert _sim_post(url, "delay").status_code == 200
    option = checkout[2]
    option.enabled = False
    option.save(update_fields=["enabled"])
    for _ in range(2):
        assert callback(url).status_code == 200
    receipt = phone.get(f"{ORDERS}/{order['id']}").json()
    assert receipt["payment_status"] == "refunded"
    assert len(receipt["returns"]) == 1
    assert kitchen() == []
    assert _sim_get(url).json()["net"] == "0.00"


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
            return _sim_post(url, "approve").status_code
        finally:
            close_old_connections()

    with ThreadPoolExecutor(2) as pool:
        assert list(pool.map(approve, range(2))) == [200, 200]
    receipt = phone.get(f"{ORDERS}/{order['id']}").json()
    assert [event["event_type"] for event in receipt["timeline"]] == ["placed", "payment_confirmed"]
    assert [row["reference"] for row in kitchen()] == [order["reference"]]
    assert _sim_get(url).json()["net"] == "107.50"
