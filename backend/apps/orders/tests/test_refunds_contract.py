"""OpenAPI contract, auth, MFA, CSRF, concurrency, ledger, and retry tests for #146."""

import json
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from django.db import close_old_connections
from django.test import Client
from jsonschema import Draft202012Validator, FormatChecker

from apps.catalog.tests.api.helpers import SPEC
from apps.finance.ledger import LedgerEntry, LedgerEntryKind
from apps.finance.tests.fixtures import (
    approve_terms_via_http,
    finance_staff_client,
    staff_cookie_client,
)
from apps.finance.tests.journeys import deliver_order_via_http
from apps.orders.models import Order
from apps.orders.refund_models import Refund
from apps.orders.tests import test_hosted
from apps.orders.tests.test_expiry_and_console import (
    _make_order,
    _make_restaurant,
    _make_user,
    _native_client,
    _platform_cookie_client,
)
from apps.orders.tests.test_placement import ORDERS

REFUNDS_LIST_URL = "/api/v1/staff/refunds"
REFUNDS_ORDER_URL = "/api/v1/staff/refunds/order"
REFUNDS_ISSUE_URL = "/api/v1/staff/refunds/issue"

devices = test_hosted.devices
checkout = test_hosted.checkout
seeded = test_hosted.seeded
simulator = test_hosted.simulator
payment = test_hosted.payment
kitchen = test_hosted.kitchen


@pytest.fixture
def placed(devices, payment):
    from apps.accounts.tests.test_addresses import post

    return post(devices[0], ORDERS, **payment).json()


@pytest.fixture
def captured(placed):
    assert (
        Client().post(
            placed["payment_url"] + "/session",
            {"action": "approve"},
            content_type="application/json",
        ).status_code
        == 200
    )
    return placed


def _validate(response, path_key, method, status):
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


def _issue_payload(grant_id, reference, *, claim="CLAIM-146-A", amount="50.00", **extra):
    return {
        "grant_id": grant_id,
        "reference": reference,
        "claim": claim,
        "amount": amount,
        "reason": "Missing side dish",
        "evidence": "Signed finance adjustment",
        **extra,
    }


def _csrf_client(client):
    csrf_resp = client.get("/api/v1/auth/csrf")
    assert csrf_resp.status_code == 200
    return csrf_resp.json()["csrfToken"]


@pytest.mark.django_db
def test_auth_scope_mfa_native_csrf_and_methods(captured):
    anon = Client()
    _validate(anon.get(REFUNDS_LIST_URL), "/staff/refunds", "get", 401)
    _validate(
        anon.get(REFUNDS_ORDER_URL, {"reference": captured["reference"]}),
        "/staff/refunds/order",
        "get",
        401,
    )
    _validate(_post_json(anon, REFUNDS_ISSUE_URL, {}), "/staff/refunds/issue", "post", 401)

    finance, finance_user, finance_grant = _platform_cookie_client(
        "fin-146@example.test", finance=True
    )
    # Wrong X-Identity-ID rejected 401.
    _validate(
        finance.get(REFUNDS_LIST_URL, HTTP_X_IDENTITY_ID="99999999"),
        "/staff/refunds",
        "get",
        401,
    )
    # Valid X-Identity-ID succeeds.
    _validate(
        finance.get(REFUNDS_LIST_URL, HTTP_X_IDENTITY_ID=str(finance_user.pk)),
        "/staff/refunds",
        "get",
        200,
    )

    # Wrong methods rejected 405.
    _validate(_post_json(finance, REFUNDS_LIST_URL, {}), "/staff/refunds", "get", 405)
    _validate(_post_json(finance, REFUNDS_ORDER_URL, {}), "/staff/refunds/order", "get", 405)
    _validate(finance.get(REFUNDS_ISSUE_URL), "/staff/refunds/issue", "post", 405)

    # Unverified MFA platform session rejected 403.
    no_mfa, _, no_mfa_grant = _platform_cookie_client(
        "fin-nomfa-146@example.test", mfa=False, finance=True
    )
    _validate(no_mfa.get(REFUNDS_LIST_URL), "/staff/refunds", "get", 403)
    _validate(
        _post_json(no_mfa, REFUNDS_ISSUE_URL, _issue_payload(no_mfa_grant.pk, captured["reference"])),
        "/staff/refunds/issue",
        "post",
        403,
    )

    # Non-finance platform permissions (can_manage, operations, support) do NOT imply finance.
    for role_name, perms in (
        ("ops", {"operations": True}),
        ("sup", {"support": True}),
        ("mgr", {"can_manage": True}),
    ):
        other, _, other_grant = _platform_cookie_client(f"{role_name}-146@example.test", **perms)
        _validate(other.get(REFUNDS_LIST_URL), "/staff/refunds", "get", 403)
        _validate(
            other.get(REFUNDS_ORDER_URL, {"reference": captured["reference"]}),
            "/staff/refunds/order",
            "get",
            403,
        )
        _validate(
            _post_json(
                other, REFUNDS_ISSUE_URL, _issue_payload(other_grant.pk, captured["reference"])
            ),
            "/staff/refunds/issue",
            "post",
            403,
        )
        # Non-JSON content type still returns 403 before payload checks.
        _validate(
            other.post(REFUNDS_ISSUE_URL, {"grant_id": other_grant.pk}),
            "/staff/refunds/issue",
            "post",
            403,
        )

    # Native bearer session rejected 403 even with finance grant.
    native_fin, _, native_grant, native_headers = staff_cookie_client(
        "native-fin-146@example.test", role="platform", native=True, finance=True
    )
    _validate(native_fin.get(REFUNDS_LIST_URL, **native_headers), "/staff/refunds", "get", 403)
    _validate(
        _post_json(
            native_fin,
            REFUNDS_ISSUE_URL,
            _issue_payload(native_grant.pk, captured["reference"]),
            **native_headers,
        ),
        "/staff/refunds/issue",
        "post",
        403,
    )

    # Customer / restaurant / driver native sessions rejected 403.
    cust_user = _make_user("cust-146@example.test")
    cust_grant = cust_user.grants.create(role="customer")
    cust_client, cust_headers = _native_client(cust_user, cust_grant)
    _validate(cust_client.get(REFUNDS_LIST_URL, **cust_headers), "/staff/refunds", "get", 403)

    # Mismatched grant_id on POST rejected 403.
    _validate(
        _post_json(finance, REFUNDS_ISSUE_URL, _issue_payload(finance_grant.pk + 999, captured["reference"])),
        "/staff/refunds/issue",
        "post",
        403,
    )

    # Missing CSRF token on cookie session with enforce_csrf_checks=True rejected 403.
    csrf_client = Client(enforce_csrf_checks=True)
    csrf_client.cookies.update(finance.cookies)
    assert (
        _post_json(
            csrf_client,
            REFUNDS_ISSUE_URL,
            _issue_payload(finance_grant.pk, captured["reference"]),
        ).status_code
        == 403
    )
    # Valid CSRF token succeeds.
    token = _csrf_client(csrf_client)
    res = _post_json(
        csrf_client,
        REFUNDS_ISSUE_URL,
        _issue_payload(finance_grant.pk, captured["reference"]),
        HTTP_X_CSRFTOKEN=token,
    )
    _validate(res, "/staff/refunds/issue", "post", 200)


@pytest.mark.django_db
def test_query_and_payload_validation(captured):
    finance, _, grant = _platform_cookie_client("val-fin-146@example.test", finance=True)

    # List query errors.
    for query in (
        "unknown=1",
        "status=invalid",
        "currency=bad",
        "sort=random",
        "page=0",
        "page=10001",
        "page_size=0",
        "page_size=51",
        "status=completed&status=failed",
        f"q={'x' * 65}",
    ):
        _validate(finance.get(f"{REFUNDS_LIST_URL}?{query}"), "/staff/refunds", "get", 400)

    # Order detail query errors and 404.
    for query in (
        "",
        "extra=1",
        "order_id=not-a-uuid",
        f"reference={captured['reference']}&order_id={captured['id']}",
        "reference=A&reference=B",
        f"reference={'X' * 25}",
    ):
        _validate(finance.get(f"{REFUNDS_ORDER_URL}?{query}"), "/staff/refunds/order", "get", 400)
    _validate(
        finance.get(f"{REFUNDS_ORDER_URL}?reference=BB-00000000"),
        "/staff/refunds/order",
        "get",
        404,
    )

    # Issue payload errors.
    base = _issue_payload(grant.pk, captured["reference"])
    for bad in (
        {**base, "extra": "nope"},
        {**base, "reason": "   "},
        {**base, "evidence": ""},
        {**base, "claim": "   "},
        {**base, "amount": "-1.00"},
        {**base, "amount": "abc"},
        {**base, "line_allocations": [1, 2]},
    ):
        _validate(_post_json(finance, REFUNDS_ISSUE_URL, bad), "/staff/refunds/issue", "post", 400)

    for bad in (
        {**base, "claim": "auto:forbidden"},
        {**base, "amount": "0.00"},
    ):
        _validate(_post_json(finance, REFUNDS_ISSUE_URL, bad), "/staff/refunds/issue", "post", 400)

    # Unknown order and COD order return 409 conflict (parity with legacy refund_console).
    _validate(
        _post_json(finance, REFUNDS_ISSUE_URL, {**base, "reference": "BB-00000000"}),
        "/staff/refunds/issue",
        "post",
        409,
    )
    cod_order = _make_order(
        _make_user("cod-buyer-146@example.test"),
        _make_restaurant(slug="cod-rest-146"),
        payment_method="cash_on_delivery",
        payment_status="cash_due",
    )
    _validate(
        _post_json(finance, REFUNDS_ISSUE_URL, {**base, "reference": cod_order.reference}),
        "/staff/refunds/issue",
        "post",
        409,
    )
    # Order detail clearly flags COD as ineligible.
    cod_detail = _validate(
        finance.get(f"{REFUNDS_ORDER_URL}?reference={cod_order.reference}"),
        "/staff/refunds/order",
        "get",
        200,
    )
    assert cod_detail["eligible"] is False
    assert cod_detail["ineligible_reason"] == "cash_on_delivery"


@pytest.mark.django_db
def test_partial_remaining_and_full_refunds_with_ledger_and_customer_confirmation(
    settings, seeded
):
    finance, _, grant = finance_staff_client("ledger-fin-146@example.test")
    approve_terms_via_http(finance, grant, seeded, currency="ILS")
    journey = deliver_order_via_http(
        settings,
        seeded,
        payment_method="electronic",
        price="100.00",
        fee="0.00",
        currency="ILS",
    )
    order_ref = journey["order"]["reference"]
    order_id = journey["order"]["id"]
    cust_client = journey["customer_client"]

    # Initial inspection before any refund.
    before = _validate(
        finance.get(f"{REFUNDS_ORDER_URL}?reference={order_ref}"),
        "/staff/refunds/order",
        "get",
        200,
    )
    assert before["eligible"] is True
    assert before["currency"] == "ILS"
    assert before["remaining_refundable"] == "100.00"
    assert before["attempt"]["net_captured"] == "100.00"
    assert before["ledger_totals"]["sale_processor"] == "100.00"
    assert before["ledger_totals"]["net_processor"] == "100.00"
    assert before["customer_returns"] == []

    # Partial refund (40.00 ILS).
    partial_payload = _issue_payload(grant.pk, order_ref, claim="PART-1", amount="40.00")
    partial = _validate(
        _post_json(finance, REFUNDS_ISSUE_URL, partial_payload),
        "/staff/refunds/issue",
        "post",
        200,
    )
    assert partial["replayed"] is False
    assert partial["previous_status"] is None
    assert partial["order_payment_status"] == "partially_refunded"
    assert partial["currency"] == "ILS"
    assert partial["remaining_refundable"] == "60.00"
    assert partial["net_captured"] == "60.00"
    assert partial["customer_returns"][0]["status"] == "partial"
    assert partial["customer_returns"][0]["amount"] == "40.00"
    assert partial["customer_returns"][0]["currency"] == "ILS"

    # Idempotent replay of same claim returns 200 without duplicating Refund or LedgerEntry.
    replay = _validate(
        _post_json(finance, REFUNDS_ISSUE_URL, partial_payload),
        "/staff/refunds/issue",
        "post",
        200,
    )
    assert replay["replayed"] is True
    assert replay["previous_status"] == "completed"
    assert Refund.objects.filter(attempt__order_id=order_id).count() == 1
    assert LedgerEntry.objects.filter(order_id=order_id, kind=LedgerEntryKind.REFUND).count() == 1

    # Altered details with same claim rejected 409 conflict.
    conflict = _validate(
        _post_json(finance, REFUNDS_ISSUE_URL, {**partial_payload, "amount": "10.00"}),
        "/staff/refunds/issue",
        "post",
        409,
    )
    assert conflict["error"] == "conflict"

    # Excessive amount rejected 409 excess_amount.
    excess = _validate(
        _post_json(
            finance,
            REFUNDS_ISSUE_URL,
            _issue_payload(grant.pk, order_ref, claim="PART-OVER", amount="60.01"),
        ),
        "/staff/refunds/issue",
        "post",
        409,
    )
    assert excess["error"] == "excess_amount"

    # Remaining balance refund (60.00 ILS) completes full refund.
    full = _validate(
        _post_json(
            finance,
            REFUNDS_ISSUE_URL,
            _issue_payload(grant.pk, order_ref, claim="PART-2", amount="60.00"),
        ),
        "/staff/refunds/issue",
        "post",
        200,
    )
    assert full["order_payment_status"] == "refunded"
    assert full["remaining_refundable"] == "0.00"
    assert full["net_captured"] == "0.00"

    # Order inspection reflects exact ledger zeroing and customer confirmation.
    after = _validate(
        finance.get(f"{REFUNDS_ORDER_URL}?order_id={order_id}"),
        "/staff/refunds/order",
        "get",
        200,
    )
    assert after["eligible"] is False
    assert after["ineligible_reason"] == "fully_refunded"
    assert after["completed_refunded_amount"] == "100.00"
    assert after["ledger_totals"]["refunded_processor"] == "100.00"
    assert after["ledger_totals"]["net_processor"] == "0.00"
    assert after["ledger_totals"]["net_restaurant"] == "0.00"
    assert after["ledger_totals"]["net_platform"] == "0.00"
    assert after["ledger_totals"]["net_driver"] == "0.00"

    # Customer-visible receipt shows exact amounts & currency without internal evidence/claim/actor.
    cust_order = cust_client.get(f"{ORDERS}/{order_id}").json()
    assert cust_order["payment_status"] == "refunded"
    assert [r["amount"] for r in cust_order["returns"]] == ["40.00", "60.00"]
    assert all(r["currency"] == "ILS" for r in cust_order["returns"])
    assert "Signed finance adjustment" not in json.dumps(cust_order)
    assert "PART-1" not in json.dumps(cust_order)
    assert "ledger-fin-146@example.test" not in json.dumps(cust_order)

    # List endpoint filtering, sorting, and summary counts.
    listed = _validate(
        finance.get(f"{REFUNDS_LIST_URL}?reference={order_ref}&status=completed&sort=created_asc"),
        "/staff/refunds",
        "get",
        200,
    )
    assert listed["summary"]["total"] == 2
    assert listed["summary"]["completed"] == 2
    assert listed["currencies"] == ["ILS"]
    assert [item["claim"] for item in listed["items"]] == ["PART-1", "PART-2"]


@pytest.mark.parametrize("outcome", ["timeout", "failed"])
@pytest.mark.django_db
def test_lost_response_and_failure_retry_never_duplicate(settings, seeded, outcome):
    finance, _, grant = finance_staff_client(f"retry-{outcome}-146@example.test")
    approve_terms_via_http(finance, grant, seeded, currency="ILS")
    journey = deliver_order_via_http(
        settings,
        seeded,
        payment_method="electronic",
        price="100.00",
        fee="0.00",
        currency="ILS",
    )
    order_ref = journey["order"]["reference"]
    order_id = journey["order"]["id"]
    payload = _issue_payload(grant.pk, order_ref, claim=f"RETRY-{outcome.upper()}", amount="50.00")

    settings.SIMULATOR_REFUND_OUTCOME = outcome
    first = _validate(
        _post_json(finance, REFUNDS_ISSUE_URL, payload),
        "/staff/refunds/issue",
        "post",
        200,
    )
    expected_status = "pending" if outcome == "timeout" else "failed"
    assert first["refund"]["status"] == expected_status
    assert first["remaining_refundable"] == "50.00"
    assert first["net_captured"] == ("50.00" if outcome == "timeout" else "100.00")
    # Pending/failed refunds must NOT post a ledger entry yet.
    assert LedgerEntry.objects.filter(order_id=order_id, kind=LedgerEntryKind.REFUND).count() == 0

    # Excessive claim cannot bypass reserved pending/failed balance.
    _validate(
        _post_json(
            finance,
            REFUNDS_ISSUE_URL,
            _issue_payload(grant.pk, order_ref, claim="RETRY-OVER", amount="50.01"),
        ),
        "/staff/refunds/issue",
        "post",
        409,
    )

    # Recheck and retry using the original claim ID once processor succeeds.
    settings.SIMULATOR_REFUND_OUTCOME = "completed"
    retried = _validate(
        _post_json(finance, REFUNDS_ISSUE_URL, payload),
        "/staff/refunds/issue",
        "post",
        200,
    )
    assert retried["replayed"] is True
    assert retried["previous_status"] == expected_status
    assert retried["refund"]["status"] == "completed"
    assert retried["order_payment_status"] == "partially_refunded"
    assert retried["net_captured"] == "50.00"

    # Second replay leaves exactly one Refund and one LedgerEntry.
    replayed = _validate(
        _post_json(finance, REFUNDS_ISSUE_URL, payload),
        "/staff/refunds/issue",
        "post",
        200,
    )
    assert replayed["replayed"] is True
    assert replayed["previous_status"] == "completed"
    assert Refund.objects.filter(attempt__order_id=order_id).count() == 1
    assert LedgerEntry.objects.filter(order_id=order_id, kind=LedgerEntryKind.REFUND).count() == 1


def _race(*fns):
    barrier = Barrier(len(fns))

    def run(fn):
        close_old_connections()
        try:
            barrier.wait(timeout=5)
            return fn().status_code
        finally:
            close_old_connections()

    with ThreadPoolExecutor(len(fns)) as pool:
        return list(pool.map(run, fns))


@pytest.mark.django_db(transaction=True)
def test_concurrent_requests_cannot_overdraw_or_duplicate(captured):
    a, _, grant_a = _platform_cookie_client("race-a-146@example.test", finance=True)
    b, _, grant_b = _platform_cookie_client("race-b-146@example.test", finance=True)

    # Two distinct claims that would exceed 107.50 -> exactly one wins.
    overdraw = _race(
        lambda: _post_json(
            a, REFUNDS_ISSUE_URL, _issue_payload(grant_a.pk, captured["reference"], claim="RACE-1", amount="75.00")
        ),
        lambda: _post_json(
            b, REFUNDS_ISSUE_URL, _issue_payload(grant_b.pk, captured["reference"], claim="RACE-2", amount="75.00")
        ),
    )
    assert sorted(overdraw) == [200, 409]
    assert Refund.objects.filter(attempt__order_id=captured["id"]).count() == 1

    # Two identical retry requests racing from the same actor -> single Refund row;
    # under PostgreSQL REPEATABLE READ the losing transaction may receive 409 conflict.
    same = _issue_payload(grant_a.pk, captured["reference"], claim="RACE-IDEM", amount="10.00")
    dup = _race(
        lambda: _post_json(a, REFUNDS_ISSUE_URL, same),
        lambda: _post_json(a, REFUNDS_ISSUE_URL, same),
    )
    assert sorted(dup) in ([200, 200], [200, 409])
    assert Refund.objects.filter(claim="RACE-IDEM").count() == 1
    # Safe re-read then idempotent retry confirms the single completed refund.
    reread = _validate(
        a.get(f"{REFUNDS_ORDER_URL}?reference={captured['reference']}"),
        "/staff/refunds/order",
        "get",
        200,
    )
    idem_items = [r for r in reread["refunds"] if r["claim"] == "RACE-IDEM"]
    assert len(idem_items) == 1
    assert idem_items[0]["status"] == "completed"
    retried = _validate(
        _post_json(a, REFUNDS_ISSUE_URL, same),
        "/staff/refunds/issue",
        "post",
        200,
    )
    assert retried["replayed"] is True
    assert retried["previous_status"] == "completed"
    assert Refund.objects.filter(claim="RACE-IDEM").count() == 1


@pytest.mark.django_db(transaction=True)
def test_concurrent_idempotent_refund_posts_single_ledger_entry(settings, seeded):
    finance, _, grant = finance_staff_client("race-ledger-fin-146@example.test")
    approve_terms_via_http(finance, grant, seeded, currency="ILS")
    journey = deliver_order_via_http(
        settings,
        seeded,
        payment_method="electronic",
        price="100.00",
        fee="0.00",
        currency="ILS",
    )
    order_ref = journey["order"]["reference"]
    order_id = journey["order"]["id"]
    payload = _issue_payload(grant.pk, order_ref, claim="RACE-LEDGER-IDEM", amount="40.00")

    results = _race(
        lambda: _post_json(finance, REFUNDS_ISSUE_URL, payload),
        lambda: _post_json(finance, REFUNDS_ISSUE_URL, payload),
    )
    assert sorted(results) in ([200, 200], [200, 409])
    assert Refund.objects.filter(attempt__order_id=order_id, claim="RACE-LEDGER-IDEM").count() == 1
    assert LedgerEntry.objects.filter(order_id=order_id, kind=LedgerEntryKind.REFUND).count() == 1

    # Safe re-read verifies exact currency, remaining balance, and single ledger entry.
    reread = _validate(
        finance.get(f"{REFUNDS_ORDER_URL}?reference={order_ref}"),
        "/staff/refunds/order",
        "get",
        200,
    )
    assert reread["currency"] == "ILS"
    assert reread["completed_refunded_amount"] == "40.00"
    assert reread["remaining_refundable"] == "60.00"
    assert reread["ledger_totals"]["refunded_processor"] == "40.00"
    assert len([e for e in reread["ledger_entries"] if e["kind"] == LedgerEntryKind.REFUND]) == 1

    # Idempotent retry after re-read returns 200 replayed without duplicating refund or ledger.
    retried = _validate(
        _post_json(finance, REFUNDS_ISSUE_URL, payload),
        "/staff/refunds/issue",
        "post",
        200,
    )
    assert retried["replayed"] is True
    assert retried["previous_status"] == "completed"
    assert Refund.objects.filter(attempt__order_id=order_id, claim="RACE-LEDGER-IDEM").count() == 1
    assert LedgerEntry.objects.filter(order_id=order_id, kind=LedgerEntryKind.REFUND).count() == 1


@pytest.mark.django_db
def test_promotion_line_allocations_validation_and_flutter_receipt_isolation(captured, devices):
    finance, _, grant = _platform_cookie_client("promo-fin-146@example.test", finance=True)
    order = Order.objects.get(pk=captured["id"])
    order.promotion = {
        "code": "SAVE10",
        "allocations": [
            {
                "index": idx,
                "discount": "0.00",
                "platform": "0.00",
                "restaurant": "0.00",
            }
            for idx in range(len(order.lines))
        ],
    }
    order.save(update_fields=["promotion"])

    detail = _validate(
        finance.get(f"{REFUNDS_ORDER_URL}?reference={order.reference}"),
        "/staff/refunds/order",
        "get",
        200,
    )
    assert detail["has_promotion"] is True
    assert detail["promotion_code"] == "SAVE10"
    assert len(detail["promotion_lines"]) >= 1

    # Missing line_allocations for partial promotion refund returns 400.
    base = _issue_payload(grant.pk, order.reference, claim="PROMO-146", amount="10.00")
    _validate(_post_json(finance, REFUNDS_ISSUE_URL, base), "/staff/refunds/issue", "post", 400)
    # Mismatched total returns 409.
    _validate(
        _post_json(
            finance,
            REFUNDS_ISSUE_URL,
            {**base, "line_allocations": json.dumps([{"index": 0, "amount": "5.00"}])},
        ),
        "/staff/refunds/issue",
        "post",
        409,
    )
    # Valid allocation succeeds and replays cleanly.
    ok_payload = {**base, "line_allocations": json.dumps([{"index": 0, "amount": "10.00"}])}
    res = _validate(_post_json(finance, REFUNDS_ISSUE_URL, ok_payload), "/staff/refunds/issue", "post", 200)
    assert res["refund"]["line_allocations"] == [{"index": 0, "amount": "10.00"}]
    replay = _validate(_post_json(finance, REFUNDS_ISSUE_URL, ok_payload), "/staff/refunds/issue", "post", 200)
    assert replay["replayed"] is True

    # Flutter/native customer receipt compatibility check (no staff internals leaked).
    receipt = devices[1].get(f"{ORDERS}/{order.pk}")
    assert receipt.status_code == 200
    body = receipt.json()
    assert body["payment_status"] == "partially_refunded"
    (ret,) = body["returns"]
    assert set(ret.keys()) == {"kind", "status", "amount", "currency", "created_at"}
    assert ret["amount"] == "10.00"
    assert ret["currency"] == order.currency
