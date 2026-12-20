import pytest
from django.test import Client

from apps.accounts.tests.test_addresses import post
from apps.orders.tests import test_hosted
from apps.orders.tests.test_placement import ORDERS

devices = test_hosted.devices
checkout = test_hosted.checkout
seeded = test_hosted.seeded
simulator = test_hosted.simulator
payment = test_hosted.payment
kitchen = test_hosted.kitchen


@pytest.fixture
def placed(devices, payment):
    return post(devices[0], ORDERS, **payment).json()


def test_cancellation_reverses_a_captured_payment_once(devices, placed, kitchen):
    web, phone = devices
    receipt = f"{ORDERS}/{placed['id']}"
    provider = Client()
    assert provider.post(placed["payment_url"], {"action": "approve"}).status_code == 200
    assert post(web, receipt + "/cancel").status_code == 200
    assert post(web, receipt + "/cancel").status_code == 409
    assert kitchen() == []
    order = phone.get(receipt).json()
    assert order["order_status"] == "cancelled"
    assert order["payment_status"] == "refunded"
    (refund,) = order["returns"]
    assert refund["amount"] == "107.50"
    assert refund["status"] == "completed"
    assert b"Net: 0.00 ILS" in provider.get(placed["payment_url"]).content


@pytest.mark.parametrize("outcome", ["rejected", "expired", "cancelled"])
def test_terminal_order_reverses_charge(outcome, devices, placed, kitchen, seeded, settings):
    from apps.orders.tests.test_expiry_and_console import (
        ORDERS_CONSOLE_URL,
        _platform_cookie_client,
    )
    from apps.orders.tests.test_kitchen_queue import ORDERS_URL, _make_user, _native_session

    if outcome == "expired":
        settings.ORDER_ACCEPTANCE_TIMEOUT_SECONDS = 0
    receipt = f"{ORDERS}/{placed['id']}"
    provider = Client()
    assert provider.post(placed["payment_url"], {"action": "approve"}).status_code == 200
    if outcome == "cancelled":
        staff, _, grant = _platform_cookie_client("ops@example.test", operations=True)
        assert (
            staff.post(
                ORDERS_CONSOLE_URL,
                {
                    "grant_id": grant.pk,
                    "order_id": placed["id"],
                    "action": "cancel",
                    "reason": "Closure",
                },
            ).status_code
            == 200
        )
    elif outcome == "expired":
        assert post(devices[0], receipt + "/cancel").status_code == 409
    else:
        user = _make_user("kitchen@example.test")
        grant = user.grants.create(role="restaurant", restaurant=seeded, member_role="kitchen")
        cook, headers = _native_session(user, grant)
        assert (
            cook.post(
                f"{ORDERS_URL}/{placed['id']}/decline",
                {"grant_id": grant.pk, "reason": "Closure"},
                content_type="application/json",
                **headers,
            ).status_code
            == 200
        )
    order = devices[0].get(receipt).json()
    assert order["order_status"] == outcome
    assert order["payment_status"] == "refunded"
    assert len(order["returns"]) == 1
    assert kitchen() == []
    assert b"Net: 0.00 ILS" in provider.get(placed["payment_url"]).content


@pytest.mark.parametrize(("outcome", "status"), [("timeout", "pending"), ("failed", "failed")])
def test_late_success_after_cancel_never_appears_in_kitchen_history(
    outcome, status, devices, placed, seeded, settings
):
    from apps.orders.tests.test_kitchen_queue import ORDERS_URL, _make_user, _native_session

    settings.SIMULATOR_REFUND_OUTCOME = outcome
    receipt = f"{ORDERS}/{placed['id']}"
    provider = Client()
    assert provider.post(placed["payment_url"], {"action": "delay"}).status_code == 200
    assert post(devices[0], receipt + "/cancel").status_code == 200
    for _ in range(2):
        assert provider.post(placed["payment_url"], {"action": "approve"}).status_code == 200
    order = devices[1].get(receipt).json()
    assert order["order_status"] == "cancelled"
    (refund,) = order["returns"]
    assert refund["status"] == status
    user = _make_user("kitchen@example.test")
    grant = user.grants.create(role="restaurant", restaurant=seeded, member_role="kitchen")
    cook, headers = _native_session(user, grant)
    assert (
        cook.get(ORDERS_URL, {"grant_id": grant.pk, "scope": "all"}, **headers).json()["orders"]
        == []
    )


FINANCE_URL = "/api/v1/staff/console/refunds"


@pytest.fixture
def captured(placed):
    assert Client().post(placed["payment_url"], {"action": "approve"}).status_code == 200
    return placed


def finance_request(captured, email="finance@example.test", claim="CASE-42", amount="50.00"):
    from apps.orders.tests.test_expiry_and_console import _platform_cookie_client

    staff, _, grant = _platform_cookie_client(email, finance=True)
    data = {
        "grant_id": grant.pk,
        "reference": captured["reference"],
        "claim": claim,
        "amount": amount,
        "evidence": "Signed adjustment",
        "reason": "Missing side",
    }
    return staff, data


def test_only_finance_may_issue_evidenced_partial_and_full_refunds(captured, devices):
    from apps.orders.tests.test_expiry_and_console import _platform_cookie_client

    staff, data = finance_request(captured)
    support, _, grant = _platform_cookie_client("support@example.test", support=True)
    assert support.get(FINANCE_URL).status_code == 403
    assert support.post(FINANCE_URL, dict(data, grant_id=grant.pk)).status_code == 403
    for field in ("claim", "reason", "evidence", "amount"):
        assert staff.post(FINANCE_URL, {**data, field: " "}).status_code == 400
    assert staff.post(FINANCE_URL, data).status_code == 200
    assert staff.post(FINANCE_URL, data).status_code == 200
    assert staff.post(FINANCE_URL, dict(data, amount="1.00")).status_code == 409
    receipt = f"{ORDERS}/{captured['id']}"
    order = devices[1].get(receipt).json()
    assert order["payment_status"] == "partially_refunded"
    (refund,) = order["returns"]
    assert refund["status"] == "partial"
    assert refund["amount"] == "50.00"
    assert "Signed adjustment" not in str(order)
    assert b"Net: 57.50 ILS" in Client().get(captured["payment_url"]).content
    assert staff.post(FINANCE_URL, dict(data, claim="CASE-43", amount="57.51")).status_code == 409
    assert staff.post(FINANCE_URL, dict(data, claim="CASE-43", amount="57.50")).status_code == 200
    assert devices[0].get(receipt).json()["payment_status"] == "refunded"
    assert b"Net: 0.00 ILS" in Client().get(captured["payment_url"]).content
    page = staff.get(FINANCE_URL).content.decode()
    for text in (
        "CASE-42",
        "CASE-43",
        "finance@example.test",
        "Signed adjustment",
        "Missing side",
        "completed",
        "57.50 ILS",
    ):
        assert text in page


@pytest.mark.parametrize("outcome", ["timeout", "failed"])
def test_retry_uses_original_claim_after_lost_response_or_failure(
    captured, devices, settings, outcome
):
    staff, data = finance_request(captured)
    settings.SIMULATOR_REFUND_OUTCOME = outcome
    assert staff.post(FINANCE_URL, data).status_code == 200
    receipt = f"{ORDERS}/{captured['id']}"
    (refund,) = devices[0].get(receipt).json()["returns"]
    assert refund["status"] == ("pending" if outcome == "timeout" else "failed")
    assert staff.post(FINANCE_URL, dict(data, claim="CASE-43", amount="58.00")).status_code == 409
    settings.SIMULATOR_REFUND_OUTCOME = "completed"
    assert staff.post(FINANCE_URL, data).status_code == 200
    assert staff.post(FINANCE_URL, data).status_code == 200
    (refund,) = devices[0].get(receipt).json()["returns"]
    assert refund["status"] == "partial"
    assert b"Net: 57.50 ILS" in Client().get(captured["payment_url"]).content
    assert post(devices[0], receipt + "/cancel").status_code == 200
    assert staff.post(FINANCE_URL, dict(data, claim="CASE-44", amount="0.01")).status_code == 409
    assert b"Net: 0.00 ILS" in Client().get(captured["payment_url"]).content
    final = devices[0].get(receipt).json()
    assert final["payment_status"] == "refunded"
    assert [r["amount"] for r in final["returns"]] == ["50.00", "57.50"]


def _race(*requests):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from django.db import close_old_connections

    barrier = Barrier(len(requests))

    def submit(request):
        close_old_connections()
        try:
            barrier.wait(timeout=5)
            return request().status_code
        finally:
            close_old_connections()

    with ThreadPoolExecutor(len(requests)) as pool:
        return list(pool.map(submit, requests))


@pytest.mark.django_db(transaction=True)
def test_concurrent_finance_adjustments_cannot_overdraw(captured, devices):
    a, first = finance_request(captured, amount="75.00")
    b, second = finance_request(
        captured, email="other@example.test", claim="CASE-49", amount="75.00"
    )
    results = _race(lambda: a.post(FINANCE_URL, first), lambda: b.post(FINANCE_URL, second))
    assert sorted(results) == [200, 409]
    receipt = f"{ORDERS}/{captured['id']}"
    (refund,) = devices[1].get(receipt).json()["returns"]
    assert refund["amount"] == "75.00"
    assert b"Net: 32.50 ILS" in Client().get(captured["payment_url"]).content


@pytest.mark.django_db(transaction=True)
def test_cancellation_expiry_callback_race_recovers_once(settings, devices, placed, kitchen):
    from apps.orders.tests.test_expiry_and_console import _platform_cookie_client
    from apps.orders.tests.test_reconcile import CONSOLE

    settings.ORDER_ACCEPTANCE_TIMEOUT_SECONDS = 0
    settings.SIMULATOR_REFUND_OUTCOME = "timeout"
    staff, _, grant = _platform_cookie_client("ops@example.test", operations=True)
    url = placed["payment_url"]
    receipt = f"{ORDERS}/{placed['id']}"
    assert Client().post(url, {"action": "approve"}).status_code == 200
    results = _race(
        lambda: post(devices[0], receipt + "/cancel"),
        lambda: post(devices[1], receipt + "/cancel"),
        lambda: test_hosted.callback(url),
    )
    assert results[:2] == [409, 409]
    assert results[2] in (200, 409)
    assert test_hosted.callback(url).status_code == 200
    order = devices[1].get(receipt).json()
    assert order["order_status"] == "expired"
    (refund,) = order["returns"]
    assert refund["status"] == "pending"
    assert (
        staff.post(
            CONSOLE,
            {
                "grant_id": grant.pk,
                "reference": placed["reference"],
                "evidence": "processor log",
                "resolution": "verify reversal",
            },
        ).status_code
        == 200
    )
    assert devices[1].get(receipt).json()["payment_status"] == "refunded"
    assert b"Net: 0.00 ILS" in Client().get(url).content
    assert kitchen() == []
