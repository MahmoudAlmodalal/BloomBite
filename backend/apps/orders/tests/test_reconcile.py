import pytest
from django.test import Client

from apps.accounts.tests.test_addresses import post
from apps.orders.tests import test_hosted
from apps.orders.tests.test_expiry_and_console import _platform_cookie_client
from apps.orders.tests.test_placement import ORDERS

devices = test_hosted.devices
checkout = test_hosted.checkout
seeded = test_hosted.seeded
simulator = test_hosted.simulator
payment = test_hosted.payment
kitchen = test_hosted.kitchen

CONSOLE = "/api/v1/staff/console/payments"


@pytest.fixture
def placed(devices, payment):
    return post(devices[0], ORDERS, **payment).json()


def test_support_can_trace_one_payment_without_hosted_capability(placed, devices):
    support, _, grant = _platform_cookie_client("help@example.test", support=True)
    other, _, _ = _platform_cookie_client("other@example.test", finance=True)
    assert devices[0].get(CONSOLE).status_code == 403
    assert other.get(CONSOLE).status_code == 403
    assert support.post(CONSOLE, {"grant_id": grant.pk}).status_code == 403
    assert placed["reference"] in support.get(CONSOLE).content.decode()
    url = placed["payment_url"]
    assert Client().post(url, {"action": "approve"}).status_code == 200
    assert placed["reference"] not in support.get(CONSOLE).content.decode()
    page = support.get(CONSOLE, {"reference": placed["reference"]}).content.decode()
    assert "107.50 ILS" in page and "•••• 4242" in page
    assert url.split("/")[-1] not in page
    assert page.index("created") < page.index("lookup")
    assert "paid" in page and 'name="evidence"' not in page


@pytest.fixture
def operator(placed):
    staff, _, grant = _platform_cookie_client("ops@example.test", operations=True)
    return staff, {
        "grant_id": grant.pk,
        "reference": placed["reference"],
        "evidence": "Provider ticket ABC",
        "resolution": "Check delayed capture",
    }


def test_lookup_timeout_persists_until_verified_then_audits_one_release(
    placed, devices, operator, kitchen
):
    staff, data = operator
    url = placed["payment_url"]
    assert Client().post(url, {"action": "timeout"}).status_code == 200
    for field in ("evidence", "resolution"):
        assert staff.post(CONSOLE, {**data, field: " "}).status_code == 400
    assert staff.post(CONSOLE, data).status_code == 200
    pending = staff.get(CONSOLE).content.decode()
    assert placed["reference"] in pending and "timeout" in pending
    assert "Provider ticket ABC" in pending and "Check delayed capture" in pending
    assert kitchen() == []
    assert Client().post(url, {"action": "delay"}).status_code == 200
    assert staff.post(CONSOLE, data).status_code == 200
    assert staff.post(CONSOLE, data).status_code == 409
    assert placed["reference"] not in staff.get(CONSOLE).content.decode()
    page = staff.get(CONSOLE, {"reference": placed["reference"]}).content.decode()
    assert page.count("Provider ticket ABC") == 2
    assert [row["reference"] for row in kitchen()] == [placed["reference"]]
    assert b"Net: 107.50 ILS" in Client().get(url).content
    assert "Provider ticket ABC" not in str(devices[0].get(f"{ORDERS}/{placed['id']}").json())


def test_replayed_and_conflicting_events_can_be_reviewed_without_charging_again(
    placed, operator, kitchen
):
    staff, data = operator
    url = placed["payment_url"]
    assert Client().post(url, {"action": "delay"}).status_code == 200
    for status in ("paid", "paid", "pending"):
        assert test_hosted.callback(url, status=status).status_code == 200
    assert test_hosted.callback(url, status="failed").status_code == 409
    page = staff.get(CONSOLE).content.decode()
    assert placed["reference"] in page and "mismatch" in page
    assert staff.post(CONSOLE, data).status_code == 200
    assert placed["reference"] not in staff.get(CONSOLE).content.decode()
    assert staff.post(CONSOLE, data).status_code == 409
    assert [row["reference"] for row in kitchen()] == [placed["reference"]]
    assert b"Net: 107.50 ILS" in Client().get(url).content


@pytest.mark.parametrize("outcome", ["failed", "timeout"])
def test_recheck_reverses_once_without_a_second_capture(
    settings, placed, devices, operator, kitchen, outcome
):
    staff, data = operator
    url = placed["payment_url"]
    receipt = f"{ORDERS}/{placed['id']}"
    settings.SIMULATOR_REFUND_OUTCOME = outcome
    assert Client().post(url, {"action": "approve"}).status_code == 200
    assert post(devices[0], receipt + "/cancel").status_code == 200
    assert placed["reference"] in staff.get(CONSOLE).content.decode()
    settings.SIMULATOR_REFUND_OUTCOME = "completed"
    assert staff.post(CONSOLE, data).status_code == 200
    assert staff.post(CONSOLE, data).status_code == 409
    assert placed["reference"] not in staff.get(CONSOLE).content.decode()
    assert b"Net: 0.00 ILS" in Client().get(url).content
    assert len(devices[1].get(receipt).json()["returns"]) == 1
    assert kitchen() == []


def test_decline_review_preserves_failure_and_protects_audit_notes(placed, operator, kitchen):
    staff, data = operator
    url = placed["payment_url"]
    assert Client().post(url, {"action": "decline"}).status_code == 200
    assert placed["reference"] in staff.get(CONSOLE).content.decode()
    assert staff.post(CONSOLE, data).status_code == 200
    assert placed["reference"] not in staff.get(CONSOLE).content.decode()
    support, _, _ = _platform_cookie_client("help@example.test", support=True)
    page = support.get(CONSOLE, {"reference": placed["reference"]}).content.decode()
    assert "failed" in page and "Provider ticket ABC" not in page
    assert b"Net: 0.00 ILS" in Client().get(url).content
    assert kitchen() == []


def test_partial_refund_is_shown_at_its_own_amount_without_evidence(placed):
    from apps.orders.tests.test_refunds import FINANCE_URL, finance_request

    assert Client().post(placed["payment_url"], {"action": "approve"}).status_code == 200
    finance, data = finance_request(placed)
    assert finance.post(FINANCE_URL, data).status_code == 200
    support, _, _ = _platform_cookie_client("support@example.test", support=True)
    page = support.get(CONSOLE, {"reference": placed["reference"]}).content.decode()
    assert "107.50 ILS" in page and "50.00 ILS" in page
    assert "Signed adjustment" not in page
