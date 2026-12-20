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
