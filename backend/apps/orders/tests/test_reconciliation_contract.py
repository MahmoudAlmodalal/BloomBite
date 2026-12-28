"""OpenAPI contract, auth, CSRF, privacy, and reconciliation tests for #145."""

import json
import uuid
from datetime import timedelta

import pytest
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.core import _digest
from apps.accounts.models import LoginSession
from apps.catalog.tests.api.helpers import SPEC
from apps.orders.tests import test_hosted
from apps.orders.tests.test_expiry_and_console import _platform_cookie_client
from apps.orders.tests.test_placement import ORDERS
LEGACY_CONSOLE = "/api/v1/staff/console/payments"

devices = test_hosted.devices
checkout = test_hosted.checkout
seeded = test_hosted.seeded
simulator = test_hosted.simulator
payment = test_hosted.payment
kitchen = test_hosted.kitchen

LIST_URL = "/api/v1/staff/payments"
RECONCILE_URL = "/api/v1/staff/payments/reconcile"
SPEC_LIST = "/staff/payments"
SPEC_RECONCILE = "/staff/payments/reconcile"


def validate_response(response, path_key, method, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    cache_directives = {d.strip() for d in response["Cache-Control"].split(",")}
    assert {"private", "no-store"} <= cache_directives, response["Cache-Control"]
    definition = SPEC["paths"][path_key][method]["responses"][str(status)]
    data = response.json()
    Draft202012Validator(
        {
            "components": SPEC["components"],
            **definition["content"]["application/json"]["schema"],
        },
        format_checker=FormatChecker(),
    ).validate(data)
    return data


def _post_json(client, url, payload, **headers):
    return client.post(url, json.dumps(payload), content_type="application/json", **headers)


def _session_client(user, grant, *, mfa_verified=True, native=False):
    token = f"pr-{user.pk}-{grant.pk}-{int(mfa_verified)}-{int(native)}-{uuid.uuid4().hex[:6]}"
    LoginSession.objects.create(
        user=user,
        grant=grant,
        mfa_verified=mfa_verified,
        native=native,
        token_digest=_digest(token),
        expires_at=timezone.now() + timedelta(hours=1),
    )
    if native:
        return Client(HTTP_AUTHORIZATION=f"Bearer {token}")
    client = Client()
    client.cookies["bb_session"] = token
    return client


@pytest.fixture
def placed(devices, payment):
    from apps.accounts.tests.test_addresses import post

    return post(devices[0], ORDERS, **payment).json()


@pytest.fixture
def operator(placed):
    staff, user, grant = _platform_cookie_client("ops-recon@example.test", operations=True)
    return staff, user, grant, {
        "grant_id": grant.pk,
        "reference": placed["reference"],
        "evidence": "Provider ticket ABC",
        "resolution": "Check delayed capture",
    }


def test_auth_scope_mfa_csrf_and_method_checks(placed, devices, operator):
    staff, ops_user, ops_grant, body = operator
    support, _, support_grant = _platform_cookie_client(
        "support-recon@example.test", support=True
    )
    finance, _, _ = _platform_cookie_client("finance-recon@example.test", finance=True)

    # Anonymous and mismatched X-Identity-ID -> 401
    anon = Client()
    validate_response(anon.get(LIST_URL), SPEC_LIST, "get", 401)
    validate_response(_post_json(anon, RECONCILE_URL, body), SPEC_RECONCILE, "post", 401)
    validate_response(
        staff.get(LIST_URL, HTTP_X_IDENTITY_ID=str(ops_user.pk + 999)), SPEC_LIST, "get", 401
    )
    validate_response(
        _post_json(staff, RECONCILE_URL, body, HTTP_X_IDENTITY_ID=str(ops_user.pk + 999)),
        SPEC_RECONCILE,
        "post",
        401,
    )

    # Customer, finance-only, unverified MFA, native bearer -> 403
    no_mfa = _session_client(ops_user, ops_grant, mfa_verified=False)
    native = _session_client(ops_user, ops_grant, mfa_verified=True, native=True)
    for client in (devices[0], finance, no_mfa, native):
        validate_response(client.get(LIST_URL), SPEC_LIST, "get", 403)
        validate_response(_post_json(client, RECONCILE_URL, body), SPEC_RECONCILE, "post", 403)

    # Support can read (read-only), cannot reconcile
    support_data = validate_response(support.get(LIST_URL), SPEC_LIST, "get", 200)
    assert support_data["can_check"] is False
    validate_response(
        _post_json(support, RECONCILE_URL, {**body, "grant_id": support_grant.pk}),
        SPEC_RECONCILE,
        "post",
        403,
    )

    # Wrong grant_id on POST -> 403
    validate_response(
        _post_json(staff, RECONCILE_URL, {**body, "grant_id": support_grant.pk}),
        SPEC_RECONCILE,
        "post",
        403,
    )

    # Method discipline -> 405
    validate_response(_post_json(staff, LIST_URL, body), SPEC_LIST, "get", 405)
    validate_response(staff.get(RECONCILE_URL), SPEC_RECONCILE, "post", 405)

    # CSRF enforced for cookie writes
    csrf_client = Client(enforce_csrf_checks=True)
    csrf_client.cookies["bb_session"] = staff.cookies["bb_session"].value
    csrf_token = csrf_client.get("/api/v1/auth/csrf").json()["csrfToken"]
    assert _post_json(csrf_client, RECONCILE_URL, body).status_code == 403
    res = _post_json(csrf_client, RECONCILE_URL, body, HTTP_X_CSRFTOKEN=csrf_token)
    validate_response(res, SPEC_RECONCILE, "post", 200)


def test_query_and_body_validation(placed, operator):
    staff, _, grant, body = operator
    validate_response(staff.get(LIST_URL, {"unknown": "1"}), SPEC_LIST, "get", 400)
    validate_response(staff.get(f"{LIST_URL}?page=1&page=2"), SPEC_LIST, "get", 400)
    validate_response(staff.get(LIST_URL, {"reference": "X" * 25}), SPEC_LIST, "get", 400)
    for bad_page in ("0", "abc", "10001"):
        validate_response(staff.get(LIST_URL, {"page": bad_page}), SPEC_LIST, "get", 400)
    for bad_size in ("0", "51", "abc"):
        validate_response(staff.get(LIST_URL, {"page_size": bad_size}), SPEC_LIST, "get", 400)

    for field in ("evidence", "resolution", "reference"):
        validate_response(
            _post_json(staff, RECONCILE_URL, {**body, field: " "}), SPEC_RECONCILE, "post", 400
        )
    validate_response(
        _post_json(staff, RECONCILE_URL, {**body, "extra": "nope"}), SPEC_RECONCILE, "post", 400
    )
    validate_response(
        _post_json(staff, RECONCILE_URL, {**body, "reference": "BB-NOTFOUND"}),
        SPEC_RECONCILE,
        "post",
        409,
    )
    assert grant.pk == body["grant_id"]


def test_timeout_delayed_confirmation_and_support_privacy(placed, devices, operator, kitchen):
    staff, _, _, body = operator
    url = placed["payment_url"]
    full_attempt_id = url.split("/")[-1]
    assert (
        Client().post(url + "/session", {"action": "timeout"}, content_type="application/json").status_code
        == 200
    )

    # Recheck while provider still reports timeout -> 200 with result="open"
    first = validate_response(_post_json(staff, RECONCILE_URL, body), SPEC_RECONCILE, "post", 200)
    assert first["result"] == "open"
    assert first["resolved"] is False
    assert first["audit_status"] == 202
    assert first["payment_status"] == "pending_payment"
    assert full_attempt_id not in json.dumps(first)
    assert kitchen() == []

    # Queue still contains the order with exact amount, masked ref, and audit note
    pending = validate_response(staff.get(LIST_URL), SPEC_LIST, "get", 200)
    assert pending["total_count"] == 1
    item = pending["items"][0]
    assert item["reference"] == placed["reference"]
    assert item["total"] == "107.50" and item["currency"] == "ILS"
    assert item["unresolved"] is True
    assert any(e["outcome"] == "timeout" for e in item["timeline"])
    assert "Provider ticket ABC" in item["checks"][0]["reason"]
    assert full_attempt_id not in json.dumps(pending)

    # Provider settles delayed capture; reconcile resolves once
    assert (
        Client().post(url + "/session", {"action": "delay"}, content_type="application/json").status_code
        == 200
    )
    second = validate_response(_post_json(staff, RECONCILE_URL, body), SPEC_RECONCILE, "post", 200)
    assert second["result"] == "resolved"
    assert second["resolved"] is True
    assert second["audit_status"] == 200
    assert second["payment_status"] == "paid"
    assert second["order_status"] == "awaiting_acceptance"

    # Repeat reconciliation rejected with 409 conflict
    validate_response(_post_json(staff, RECONCILE_URL, body), SPEC_RECONCILE, "post", 409)
    assert validate_response(staff.get(LIST_URL), SPEC_LIST, "get", 200)["total_count"] == 0
    assert [row["reference"] for row in kitchen()] == [placed["reference"]]
    assert Client().get(url + "/session").json()["net"] == "107.50"
    assert "Provider ticket ABC" not in str(devices[0].get(f"{ORDERS}/{placed['id']}").json())

    # Support lookup with lowercase reference hides audit notes and session URL
    support, _, _ = _platform_cookie_client("support-view@example.test", support=True)
    detail = validate_response(
        support.get(LIST_URL, {"reference": placed["reference"].lower()}),
        SPEC_LIST,
        "get",
        200,
    )
    assert detail["can_check"] is False
    assert detail["items"][0]["checks"] == []
    assert detail["items"][0]["attempts"][0]["masked_reference"] == "•••• 4242"
    kinds = [ev["kind"] for ev in detail["items"][0]["timeline"]]
    assert kinds.index("created") < kinds.index("lookup")
    raw = json.dumps(detail)
    assert full_attempt_id not in raw
    assert "Provider ticket ABC" not in raw


def test_delayed_callbacks_and_repeat_reconciliation_single_effect(placed, operator, kitchen):
    staff, _, _, body = operator
    url = placed["payment_url"]
    assert (
        Client().post(url + "/session", {"action": "delay"}, content_type="application/json").status_code
        == 200
    )
    for status in ("paid", "paid", "pending"):
        assert test_hosted.callback(url, status=status).status_code == 200
    assert test_hosted.callback(url, status="failed").status_code == 409

    listing = validate_response(staff.get(LIST_URL), SPEC_LIST, "get", 200)
    assert any(ev["outcome"] == "mismatch" for ev in listing["items"][0]["timeline"])

    resolved = validate_response(_post_json(staff, RECONCILE_URL, body), SPEC_RECONCILE, "post", 200)
    assert resolved["result"] == "resolved"
    assert resolved["payment_status"] == "paid"
    validate_response(_post_json(staff, RECONCILE_URL, body), SPEC_RECONCILE, "post", 409)
    assert validate_response(staff.get(LIST_URL), SPEC_LIST, "get", 200)["total_count"] == 0
    assert [row["reference"] for row in kitchen()] == [placed["reference"]]
    assert Client().get(url + "/session").json()["net"] == "107.50"


def test_decline_review_preserves_failure_and_hides_notes(placed, operator, kitchen):
    staff, _, _, body = operator
    url = placed["payment_url"]
    assert (
        Client().post(url + "/session", {"action": "decline"}, content_type="application/json").status_code
        == 200
    )
    assert validate_response(staff.get(LIST_URL), SPEC_LIST, "get", 200)["total_count"] == 1
    res = validate_response(_post_json(staff, RECONCILE_URL, body), SPEC_RECONCILE, "post", 200)
    assert res["result"] == "resolved"
    assert res["payment_status"] == "failed"
    assert kitchen() == []
    assert Client().get(url + "/session").json()["net"] == "0.00"

    support, _, _ = _platform_cookie_client("support-decline@example.test", support=True)
    detail = validate_response(
        support.get(LIST_URL, {"reference": placed["reference"]}), SPEC_LIST, "get", 200
    )
    assert detail["items"][0]["payment_status"] == "failed"
    assert "Provider ticket ABC" not in json.dumps(detail)


@pytest.mark.parametrize("outcome", ["failed", "timeout"])
def test_recheck_reverses_once_without_second_capture(
    settings, placed, devices, operator, kitchen, outcome
):
    from apps.accounts.tests.test_addresses import post

    staff, _, _, body = operator
    url = placed["payment_url"]
    receipt = f"{ORDERS}/{placed['id']}"
    settings.SIMULATOR_REFUND_OUTCOME = outcome
    assert (
        Client().post(url + "/session", {"action": "approve"}, content_type="application/json").status_code
        == 200
    )
    assert post(devices[0], receipt + "/cancel").status_code == 200
    assert validate_response(staff.get(LIST_URL), SPEC_LIST, "get", 200)["total_count"] == 1

    settings.SIMULATOR_REFUND_OUTCOME = "completed"
    res = validate_response(_post_json(staff, RECONCILE_URL, body), SPEC_RECONCILE, "post", 200)
    assert res["result"] == "resolved"
    validate_response(_post_json(staff, RECONCILE_URL, body), SPEC_RECONCILE, "post", 409)
    assert Client().get(url + "/session").json()["net"] == "0.00"
    assert len(devices[1].get(receipt).json()["returns"]) == 1
    assert kitchen() == []


def test_partial_refund_shows_own_amount_without_adjustments(placed):
    from apps.orders.tests.test_refunds import FINANCE_URL, finance_request

    assert (
        Client().post(
            placed["payment_url"] + "/session",
            {"action": "approve"},
            content_type="application/json",
        ).status_code
        == 200
    )
    finance, data = finance_request(placed)
    assert finance.post(FINANCE_URL, data, content_type="application/json").status_code == 200

    support, _, _ = _platform_cookie_client("support-partial@example.test", support=True)
    detail = validate_response(
        support.get(LIST_URL, {"reference": placed["reference"]}), SPEC_LIST, "get", 200
    )
    events = detail["items"][0]["timeline"]
    amounts = {ev["amount"] for ev in events}
    assert "107.50" in amounts and "50.00" in amounts
    assert any(ev["refund_suffix"] for ev in events if ev["amount"] == "50.00")
    assert "Signed adjustment" not in json.dumps(detail)


def test_legacy_html_console_regression(placed, operator):
    staff, _, _, body = operator
    response = staff.get(LEGACY_CONSOLE, HTTP_ACCEPT="text/html")
    assert response.status_code == 302
    assert response["Location"] == "/admin/payments"
    assert {"private", "no-store"} <= {d.strip() for d in response["Cache-Control"].split(",")}
    assert "Accept" in response["Vary"] and "Cookie" in response["Vary"]
    legacy_post = staff.post(LEGACY_CONSOLE, body)
    assert legacy_post.status_code == 410
    assert legacy_post.json() == {"error": "legacy_html_retired"}
    assert "no-store" in legacy_post["Cache-Control"]
