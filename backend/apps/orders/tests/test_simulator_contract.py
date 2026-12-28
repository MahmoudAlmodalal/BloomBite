"""Test-only capability and exchange contract for the hosted payment simulator."""

import pytest
from django.test import Client
from jsonschema import Draft202012Validator

from apps.accounts.tests.test_addresses import post
from apps.catalog.tests.api.helpers import SPEC
from apps.orders.tests import test_hosted
from apps.orders.tests.test_placement import ORDERS

devices = test_hosted.devices
checkout = test_hosted.checkout
seeded = test_hosted.seeded
simulator = test_hosted.simulator
payment = test_hosted.payment


def exchange(response, method, status):
    assert response.status_code == status, response.content
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
    contract = SPEC["paths"]["/payments/simulator/{attempt_id}/session"]
    schema = contract[method]["responses"][str(status)]["content"]["application/json"]["schema"]
    Draft202012Validator(schema).validate(response.json())
    return response.json()


@pytest.fixture
def placed(devices, payment, settings):
    settings.DASHBOARD_ROLLOUT_GROUPS = "payment_simulator"
    settings.CSRF_TRUSTED_ORIGINS = ["https://web.example.test"]
    return post(devices[0], ORDERS, **payment).json()


def test_hosted_link_redirects_after_validation_and_keeps_legacy_fallback(placed, settings):
    client = Client()
    url = placed["payment_url"]
    attempt = url.split("/")[-1]
    redirect = client.get(url + "?lang=ar&theme=dark&next=/steal&token=secret")
    assert redirect.status_code == 302
    assert redirect["Location"] == (
        f"https://web.example.test/payments/simulator/{attempt}?lang=ar&theme=dark"
    )
    assert "no-store" in redirect["Cache-Control"]
    assert "private" in redirect["Cache-Control"]
    legacy_get = client.get(url + "?legacy=1")
    assert legacy_get.status_code == 410
    assert legacy_get.json() == {"error": "legacy_html_retired"}
    assert "no-store" in legacy_get["Cache-Control"]
    legacy_post = client.post(url, {"action": "timeout"})
    assert legacy_post.status_code == 410
    assert legacy_post.json() == {"error": "legacy_html_retired"}
    assert "no-store" in legacy_post["Cache-Control"]
    settings.CSRF_TRUSTED_ORIGINS = ["https://*.example.test"]
    wildcard = client.get(url)
    assert wildcard.status_code == 410
    assert wildcard.json() == {"error": "legacy_html_retired"}
    assert "no-store" in wildcard["Cache-Control"]
    proxied = client.get(url + "?lang=x&theme=dark", HTTP_X_BLOOMBITE_PROXY="web")
    assert proxied["Location"] == f"/payments/simulator/{attempt}?theme=dark"
    settings.DASHBOARD_ROLLOUT_GROUPS = ""
    disabled = client.get(url)
    assert disabled.status_code == 410
    assert disabled.json() == {"error": "legacy_html_retired"}
    assert "no-store" in disabled["Cache-Control"]
    assert client.get(url + "/session").status_code == 200
    settings.PAYMENT_SANDBOX_APPROVED = False
    assert client.get(url + "/session").status_code == 404


def test_hosted_snapshot_and_delayed_capture_share_the_original_attempt(placed, devices):
    client = Client(enforce_csrf_checks=True)
    url = placed["payment_url"] + "/session"
    initial = exchange(client.get(url), "get", 200)
    assert initial == {
        "amount": "107.50",
        "currency": "ILS",
        "net": "0.00",
        "method": "electronic",
        "masked_reference": "",
        "provider_status": "pending",
    }
    for action, status in (("timeout", "timeout"), ("delay", "paid")):
        result = client.post(url, {"action": action}, content_type="application/json")
        state = exchange(result, "post", 200)
        assert state["provider_status"] == status
        assert exchange(client.get(url), "get", 200) == state
    assert state["net"] == "107.50"
    receipt = f"{ORDERS}/{placed['id']}"
    assert devices[1].get(receipt).json()["payment_status"] == "pending_payment"
    assert post(devices[1], receipt + "/payment").json()["order"]["payment_status"] == "paid"
    assert test_hosted.callback(placed["payment_url"]).status_code == 200
    assert test_hosted.callback(placed["payment_url"]).status_code == 200
    assert exchange(client.get(url), "get", 200) == state


def test_unknown_attempt_and_disabled_sandbox_never_redirect_or_accept_actions(placed, settings):
    client = Client()
    url = placed["payment_url"]
    unknown = "/api/v1/payments/simulator/00000000-0000-0000-0000-000000000000"
    for target in (unknown, url):
        if target == url:
            settings.PAYMENT_SANDBOX_APPROVED = False
        assert client.get(target).status_code == 404
        exchange(client.get(target + "/session"), "get", 404)
        exchange(
            client.post(
                target + "/session", {"action": "approve"}, content_type="application/json"
            ),
            "post",
            404,
        )


def test_invalid_writes_and_duplicate_submissions_do_not_override_a_decline(placed, devices):
    client = Client(enforce_csrf_checks=True)
    url = placed["payment_url"] + "/session"
    exchange(client.post(url, {"action": "approve"}), "post", 400)
    for body in ("{", {"action": "approve", "currency": "USD"}, {"action": "unknown"}):
        exchange(client.post(url, body, content_type="application/json"), "post", 400)
    assert exchange(client.get(url), "get", 200)["provider_status"] == "pending"
    for action in ("decline", "approve"):
        result = client.post(url, {"action": action}, content_type="application/json")
        assert exchange(result, "post", 200)["provider_status"] == "failed"
    receipt = devices[1].get(f"{ORDERS}/{placed['id']}").json()
    assert receipt["payment_status"] == "failed"
