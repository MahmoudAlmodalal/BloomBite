"""OpenAPI contract, transition, privacy, CSRF, MFA, and concurrency tests for #147."""

import json
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
from threading import Barrier

import pytest
from django.db import connections
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.core import _digest
from apps.accounts.models import Grant, LoginSession
from apps.catalog.tests.api.helpers import SPEC
from apps.finance.ledger import LedgerEntry, LedgerEntryKind
from apps.finance.terms import snapshot_order_terms
from apps.finance.tests.fixtures import approve_terms_via_http
from apps.orders.cash_models import CashReimbursement
from apps.orders.tests import test_delivery
LEGACY_CASH_URL = "/api/v1/staff/console/cash-reimbursements"
from apps.orders.tests.test_delivery import deliver
from apps.orders.tests.test_expiry_and_console import (
    ORDERS_CONSOLE_URL,
    _make_order,
    _make_restaurant,
    _make_user,
    _native_client,
    _platform_cookie_client,
)

LIST_URL = "/api/v1/staff/cash-reimbursements"
ELIGIBILITY_URL = "/api/v1/staff/cash-reimbursements/eligibility"
ACTIONS_URL = "/api/v1/staff/cash-reimbursements/actions"

dispatch = test_delivery.dispatch
assigned = test_delivery.assigned
ready = test_delivery.ready
receipt = test_delivery.receipt
picked_up = test_delivery.picked_up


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


def _session_client(user, grant, *, mfa_verified=True, native=False):
    token = f"cr-{user.pk}-{grant.pk}-{int(mfa_verified)}-{int(native)}-{uuid.uuid4().hex[:6]}"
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


def _post_json(client, payload, **headers):
    return client.post(
        ACTIONS_URL,
        data=json.dumps(payload),
        content_type="application/json",
        **headers,
    )


def _csrf_client(base_client):
    csrf_client = Client(enforce_csrf_checks=True)
    csrf_client.cookies = base_client.cookies
    token = csrf_client.get("/api/v1/auth/csrf").json()["csrfToken"]
    return csrf_client, {"HTTP_X_CSRFTOKEN": token}


def _approve_payload(grant, order, **overrides):
    base = {
        "grant_id": grant.pk,
        "action": "approve",
        "reference": order.reference,
        "claim": "CASE-701",
        "amount": "20.00",
        "reason": "Missing dish",
        "evidence": "Signed complaint #701",
    }
    base.update(overrides)
    return base


def _seed_eligible_financial_terms(client, grant, order):
    """Approve commercial terms via HTTP and freeze the checkout snapshot before delivery."""
    approve_terms_via_http(
        client,
        grant,
        order.restaurant,
        currency=order.currency,
        commission_basis="merchandise_subtotal",
        commission_rate_percent="10.0000",
        delivery_responsibility="merchant",
        fee_allocation="delivery_owner",
        discount_funding="restaurant",
        rounding_policy="HALF_EVEN",
        payout_evidence_ref=f"EVD-CR-{order.reference}",
    )
    return snapshot_order_terms(order, at=timezone.now())


@pytest.fixture
def finance_actor(settings):
    settings.PAYMENT_PROVIDER = ""
    settings.PAYMENT_SANDBOX_APPROVED = False
    return _platform_cookie_client("cr-finance@example.test", finance=True)


@pytest.mark.django_db
def test_cash_reimbursements_auth_mfa_scope_csrf_matrix():
    rest = _make_restaurant("cr-auth-kitchen")
    cust = _make_user("cr-auth-cust@example.test")
    cust_grant = cust.grants.create(role="customer")
    owner = _make_user("cr-auth-owner@example.test")
    owner_grant = owner.grants.create(role="restaurant", restaurant=rest, member_role="owner")
    order = _make_order(cust, rest)
    elig_url = f"{ELIGIBILITY_URL}?reference={order.reference}"

    # Anonymous -> 401 on all endpoints
    anon = Client()
    assert validate_response(anon.get(LIST_URL), "/staff/cash-reimbursements", "get", 401) == {
        "error": "unauthorized"
    }
    assert validate_response(
        anon.get(elig_url), "/staff/cash-reimbursements/eligibility", "get", 401
    ) == {"error": "unauthorized"}
    assert validate_response(
        _post_json(anon, {}), "/staff/cash-reimbursements/actions", "post", 401
    ) == {"error": "unauthorized"}

    # Non-finance platform capabilities -> 403
    for label, perms in (
        ("ops", {"operations": True}),
        ("mgr", {"can_manage": True}),
        ("sup", {"support": True}),
        ("cashier", {"cashier": True}),
    ):
        client, _, grant = _platform_cookie_client(f"cr-{label}@example.test", **perms)
        assert validate_response(client.get(LIST_URL), "/staff/cash-reimbursements", "get", 403) == {
            "error": "forbidden"
        }
        assert validate_response(
            client.get(elig_url), "/staff/cash-reimbursements/eligibility", "get", 403
        ) == {"error": "forbidden"}
        assert validate_response(
            _post_json(client, _approve_payload(grant, order)),
            "/staff/cash-reimbursements/actions",
            "post",
            403,
        ) == {"error": "forbidden"}

    # Unverified MFA -> 403
    no_mfa_user = _make_user("cr-nomfa@example.test")
    no_mfa_grant = Grant.objects.create(user=no_mfa_user, role="platform", finance=True)
    no_mfa_client = _session_client(no_mfa_user, no_mfa_grant, mfa_verified=False)
    assert validate_response(
        no_mfa_client.get(LIST_URL), "/staff/cash-reimbursements", "get", 403
    ) == {"error": "forbidden"}
    assert validate_response(
        _post_json(no_mfa_client, _approve_payload(no_mfa_grant, order)),
        "/staff/cash-reimbursements/actions",
        "post",
        403,
    ) == {"error": "forbidden"}

    # Native Bearer platform session -> 403 (browser-only)
    native_user = _make_user("cr-native@example.test")
    native_grant = Grant.objects.create(user=native_user, role="platform", finance=True)
    native_client = _session_client(native_user, native_grant, mfa_verified=True, native=True)
    assert validate_response(
        native_client.get(LIST_URL), "/staff/cash-reimbursements", "get", 403
    ) == {"error": "forbidden"}
    assert validate_response(
        native_client.get(elig_url), "/staff/cash-reimbursements/eligibility", "get", 403
    ) == {"error": "forbidden"}
    assert validate_response(
        _post_json(native_client, _approve_payload(native_grant, order)),
        "/staff/cash-reimbursements/actions",
        "post",
        403,
    ) == {"error": "forbidden"}

    # Customer & restaurant owner -> 403
    for user, grant in ((cust, cust_grant), (owner, owner_grant)):
        client, headers = _native_client(user, grant)
        assert validate_response(
            client.get(LIST_URL, **headers), "/staff/cash-reimbursements", "get", 403
        ) == {"error": "forbidden"}
        assert validate_response(
            _post_json(client, _approve_payload(grant, order), **headers),
            "/staff/cash-reimbursements/actions",
            "post",
            403,
        ) == {"error": "forbidden"}

    # Valid finance session checks: mismatched X-Identity-ID, grant_id mismatch, CSRF, methods
    fin_client, fin_user, fin_grant = _platform_cookie_client("cr-fin-auth@example.test", finance=True)
    assert validate_response(
        fin_client.get(LIST_URL, HTTP_X_IDENTITY_ID=str(fin_user.pk + 999)),
        "/staff/cash-reimbursements",
        "get",
        401,
    ) == {"error": "unauthorized"}
    assert validate_response(
        _post_json(fin_client, _approve_payload(fin_grant, order, grant_id=fin_grant.pk + 999)),
        "/staff/cash-reimbursements/actions",
        "post",
        403,
    ) == {"error": "forbidden"}

    csrf_client, _ = _csrf_client(fin_client)
    assert (
        _post_json(csrf_client, _approve_payload(fin_grant, order)).status_code == 403
    )

    for method in ("post", "put", "patch", "delete"):
        assert validate_response(
            getattr(fin_client, method)(LIST_URL), "/staff/cash-reimbursements", "get", 405
        ) == {"error": "method_not_allowed"}
        assert validate_response(
            getattr(fin_client, method)(elig_url),
            "/staff/cash-reimbursements/eligibility",
            "get",
            405,
        ) == {"error": "method_not_allowed"}
    for method in ("get", "put", "patch", "delete"):
        assert validate_response(
            getattr(fin_client, method)(ACTIONS_URL), "/staff/cash-reimbursements/actions", "post", 405
        ) == {"error": "method_not_allowed"}


@pytest.mark.django_db
def test_eligibility_lifecycle_privacy_filters_and_errors(
    finance_actor, dispatch, assigned, picked_up, receipt
):
    fin_client, fin_user, fin_grant = finance_actor
    csrf_client, csrf_headers = _csrf_client(fin_client)
    order = dispatch[0].order
    rest = order.restaurant
    cust = order.customer

    # Electronic order -> not_cash_on_delivery
    card_order = _make_order(cust, rest, payment_method="electronic", payment_status="paid")
    card_elig = validate_response(
        fin_client.get(f"{ELIGIBILITY_URL}?reference={card_order.reference}"),
        "/staff/cash-reimbursements/eligibility",
        "get",
        200,
    )
    assert card_elig["eligible"] is False
    assert card_elig["reason_code"] == "not_cash_on_delivery"

    # Unpaid COD order -> not_paid
    unpaid_elig = validate_response(
        fin_client.get(f"{ELIGIBILITY_URL}?reference={order.reference.lower()}"),
        "/staff/cash-reimbursements/eligibility",
        "get",
        200,
    )
    assert unpaid_elig["eligible"] is False
    assert unpaid_elig["reason_code"] == "not_paid"

    # Unknown order -> 404, invalid queries -> 400
    assert validate_response(
        fin_client.get(f"{ELIGIBILITY_URL}?reference=BB-DOESNOTEXIST"),
        "/staff/cash-reimbursements/eligibility",
        "get",
        404,
    ) == {"error": "order_not_found"}
    assert validate_response(
        fin_client.get(ELIGIBILITY_URL),
        "/staff/cash-reimbursements/eligibility",
        "get",
        400,
    ) == {"error": "invalid_query"}
    assert validate_response(
        fin_client.get(f"{ELIGIBILITY_URL}?reference={order.reference}&extra=1"),
        "/staff/cash-reimbursements/eligibility",
        "get",
        400,
    ) == {"error": "invalid_query"}

    # Seed eligible approved commercial terms before delivery so the sale ledger entry posts.
    _seed_eligible_financial_terms(fin_client, fin_grant, order)

    # Deliver with collected cash
    assert deliver(*assigned, picked_up, cash_collected="35.00").status_code == 200
    sale_entry = LedgerEntry.objects.get(order=order, kind=LedgerEntryKind.SALE)
    assert sale_entry.cash == Decimal("35.00")
    assert sale_entry.processor == Decimal("0.00")
    assert sale_entry.restaurant == Decimal("32.00")
    assert sale_entry.platform == Decimal("3.00")
    assert sale_entry.driver_amount == Decimal("0.00")
    assert sale_entry.commission == Decimal("3.00")
    elig_ok = validate_response(
        fin_client.get(f"{ELIGIBILITY_URL}?reference={order.reference}"),
        "/staff/cash-reimbursements/eligibility",
        "get",
        200,
    )
    assert elig_ok["eligible"] is True
    assert elig_ok["reason_code"] is None
    assert elig_ok["order"]["cash_collected"] == "35.00"
    assert elig_ok["order"]["available_amount"] == "35.00"

    # Validation errors -> 400
    assert validate_response(
        _post_json(csrf_client, _approve_payload(fin_grant, order, action="unknown"), **csrf_headers),
        "/staff/cash-reimbursements/actions",
        "post",
        400,
    ) == {"error": "invalid_action"}
    assert validate_response(
        _post_json(csrf_client, _approve_payload(fin_grant, order, extra="nope"), **csrf_headers),
        "/staff/cash-reimbursements/actions",
        "post",
        400,
    ) == {"error": "invalid_payload"}
    assert validate_response(
        _post_json(csrf_client, _approve_payload(fin_grant, order, evidence="  "), **csrf_headers),
        "/staff/cash-reimbursements/actions",
        "post",
        400,
    ) == {"error": "invalid"}

    # Approve via JSON + CSRF
    approved = validate_response(
        _post_json(
            csrf_client,
            _approve_payload(fin_grant, order, claim="case-701", amount="10.00"),
            **csrf_headers,
        ),
        "/staff/cash-reimbursements/actions",
        "post",
        200,
    )
    assert approved["action"] == "approve"
    assert approved["message_code"] == "recorded"
    assert approved["no_transfer_notice"] is True
    assert approved["item"]["claim"] == "CASE-701"
    assert approved["item"]["status"] == "pending"
    assert approved["item"]["revision"] == 1
    assert approved["item"]["allowed_actions"] == ["complete", "fail"]
    assert approved["item"]["ledger_entry_reference"] is None

    # Duplicate claim (case-insensitive) -> 409
    assert validate_response(
        _post_json(
            csrf_client,
            _approve_payload(fin_grant, order, claim="CASE-701", amount="10.00"),
            **csrf_headers,
        ),
        "/staff/cash-reimbursements/actions",
        "post",
        409,
    ) == {"error": "conflict"}

    # Fail -> Retry -> stale revision rejected -> Complete
    failed = validate_response(
        _post_json(
            csrf_client,
            {
                "grant_id": fin_grant.pk,
                "action": "fail",
                "claim": "CASE-701",
                "revision": 1,
                "evidence": "Recipient unreachable",
            },
            **csrf_headers,
        ),
        "/staff/cash-reimbursements/actions",
        "post",
        200,
    )
    assert failed["item"]["status"] == "failed"
    assert failed["item"]["revision"] == 2
    assert failed["item"]["allowed_actions"] == ["retry"]

    retried = validate_response(
        _post_json(
            csrf_client,
            {
                "grant_id": fin_grant.pk,
                "action": "retry",
                "claim": "CASE-701",
                "revision": 2,
                "evidence": "Recipient confirmed",
            },
            **csrf_headers,
        ),
        "/staff/cash-reimbursements/actions",
        "post",
        200,
    )
    assert retried["item"]["status"] == "pending"
    assert retried["item"]["revision"] == 3

    # Stale revision -> 409
    assert validate_response(
        _post_json(
            csrf_client,
            {
                "grant_id": fin_grant.pk,
                "action": "complete",
                "claim": "CASE-701",
                "revision": 1,
                "evidence": "Stale slip",
            },
            **csrf_headers,
        ),
        "/staff/cash-reimbursements/actions",
        "post",
        409,
    ) == {"error": "conflict"}

    completed = validate_response(
        _post_json(
            csrf_client,
            {
                "grant_id": fin_grant.pk,
                "action": "complete",
                "claim": "CASE-701",
                "revision": 3,
                "evidence": "Payout slip 701",
            },
            **csrf_headers,
        ),
        "/staff/cash-reimbursements/actions",
        "post",
        200,
    )
    assert completed["item"]["status"] == "completed"
    assert completed["item"]["revision"] == 4
    assert completed["item"]["allowed_actions"] == []
    expected_ledger_ref = f"order:{order.pk}:cash_reimbursement:{completed['item']['id']}"
    assert completed["item"]["ledger_entry_reference"] == expected_ledger_ref
    refund_entries = list(LedgerEntry.objects.filter(reference=expected_ledger_ref))
    assert len(refund_entries) == 1
    refund_entry = refund_entries[0]
    assert refund_entry.order_id == order.pk
    assert refund_entry.kind == LedgerEntryKind.REFUND
    assert refund_entry.original_id == sale_entry.pk
    assert refund_entry.currency == order.currency
    assert refund_entry.cash == Decimal("-10.00")
    assert refund_entry.processor == Decimal("0.00")
    assert refund_entry.restaurant == Decimal("-9.14")
    assert refund_entry.platform == Decimal("-0.86")
    assert refund_entry.driver_amount == Decimal("0.00")
    assert refund_entry.commission == Decimal("-0.86")
    assert refund_entry.cash + refund_entry.processor == (
        refund_entry.restaurant + refund_entry.platform + refund_entry.driver_amount
    )
    assert [e["actor_email"] for e in completed["item"]["events"]] == [fin_user.email] * 4

    # Replay complete / retry after completed -> 409, still 1 ledger entry
    assert validate_response(
        _post_json(
            csrf_client,
            {
                "grant_id": fin_grant.pk,
                "action": "complete",
                "claim": "CASE-701",
                "revision": 3,
                "evidence": "Payout slip 701",
            },
            **csrf_headers,
        ),
        "/staff/cash-reimbursements/actions",
        "post",
        409,
    ) == {"error": "conflict"}
    assert LedgerEntry.objects.filter(reference=expected_ledger_ref).count() == 1

    # Approve remaining 25.00 -> next 0.01 rejected -> eligibility shows no_available_cash
    assert validate_response(
        _post_json(
            csrf_client,
            _approve_payload(fin_grant, order, claim="CASE-702", amount="25.00"),
            **csrf_headers,
        ),
        "/staff/cash-reimbursements/actions",
        "post",
        200,
    )["item"]["claim"] == "CASE-702"
    assert validate_response(
        _post_json(
            csrf_client,
            _approve_payload(fin_grant, order, claim="CASE-703", amount="0.01"),
            **csrf_headers,
        ),
        "/staff/cash-reimbursements/actions",
        "post",
        409,
    ) == {"error": "conflict"}

    elig_exhausted = validate_response(
        fin_client.get(f"{ELIGIBILITY_URL}?reference={order.reference}"),
        "/staff/cash-reimbursements/eligibility",
        "get",
        200,
    )
    assert elig_exhausted["eligible"] is False
    assert elig_exhausted["reason_code"] == "no_available_cash"
    assert elig_exhausted["order"]["available_amount"] == "0.00"

    # List filters, summary, and pagination
    listed = validate_response(
        fin_client.get(LIST_URL, {"status": "completed", "claim": "case-701"}),
        "/staff/cash-reimbursements",
        "get",
        200,
    )
    assert [row["claim"] for row in listed["items"]] == ["CASE-701"]
    assert listed["summary"] == {"total": 2, "pending": 1, "failed": 0, "completed": 1}

    paged = validate_response(
        fin_client.get(LIST_URL, {"page": "1", "page_size": "1"}),
        "/staff/cash-reimbursements",
        "get",
        200,
    )
    assert len(paged["items"]) == 1
    assert paged["total_count"] == 2
    assert paged["has_next"] is True

    for params, code in (
        ({"unknown": "1"}, "invalid_query"),
        ({"status": "bogus"}, "invalid_status"),
        ({"page": "0"}, "invalid_page"),
        ({"page_size": "51"}, "invalid_page_size"),
        ({"q": "x" * 121}, "invalid_query"),
        ({"reference": "x" * 25}, "invalid_reference"),
        ({"claim": "x" * 65}, "invalid_claim"),
    ):
        assert validate_response(
            fin_client.get(LIST_URL, params), "/staff/cash-reimbursements", "get", 400
        ) == {"error": code}

    # Customer receipt never leaks claim, evidence, reason, or staff actor email
    raw_receipt = json.dumps(receipt()["returns"])
    for secret in ("CASE-701", "Payout slip 701", "Missing dish", fin_user.email):
        assert secret not in raw_receipt


@pytest.mark.django_db(transaction=True)
def test_concurrent_approvals_and_completions_prevent_duplicates(
    finance_actor, dispatch, assigned, picked_up, receipt
):
    fin_client, _, fin_grant = finance_actor
    order = dispatch[0].order
    _seed_eligible_financial_terms(fin_client, fin_grant, order)
    assert deliver(*assigned, picked_up, cash_collected="35.00").status_code == 200
    sale_entry = LedgerEntry.objects.get(order=order, kind=LedgerEntryKind.SALE)
    second = _platform_cookie_client("cr-finance-2@example.test", finance=True)
    barrier = Barrier(2, timeout=10)

    def approve_concurrent(operator, claim):
        client, _, grant = operator
        try:
            barrier.wait()
            return _post_json(
                client, _approve_payload(grant, order, claim=claim, amount="20.00")
            ).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(approve_concurrent, (finance_actor, second), ("CONC-A", "CONC-B")))
        assert sorted(results) == [200, 409]

    item = CashReimbursement.objects.get(order=order)
    barrier2 = Barrier(2, timeout=10)

    def complete_concurrent(operator, evidence):
        client, _, grant = operator
        try:
            barrier2.wait()
            return _post_json(
                client,
                {
                    "grant_id": grant.pk,
                    "action": "complete",
                    "claim": item.claim,
                    "revision": 1,
                    "evidence": evidence,
                },
            ).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results2 = list(pool.map(complete_concurrent, (finance_actor, second), ("Slip-A", "Slip-B")))
        assert sorted(results2) == [200, 409]

    expected_ref = f"order:{order.pk}:cash_reimbursement:{item.pk}"
    refund_entries = list(LedgerEntry.objects.filter(reference=expected_ref))
    assert len(refund_entries) == 1
    refund_entry = refund_entries[0]
    assert refund_entry.order_id == order.pk
    assert refund_entry.kind == LedgerEntryKind.REFUND
    assert refund_entry.original_id == sale_entry.pk
    assert refund_entry.currency == order.currency
    assert refund_entry.cash == Decimal("-20.00")
    assert refund_entry.processor == Decimal("0.00")
    assert refund_entry.restaurant == Decimal("-18.29")
    assert refund_entry.platform == Decimal("-1.71")
    assert refund_entry.driver_amount == Decimal("0.00")
    assert refund_entry.commission == Decimal("-1.71")
    assert refund_entry.cash + refund_entry.processor == (
        refund_entry.restaurant + refund_entry.platform + refund_entry.driver_amount
    )
    assert LedgerEntry.objects.filter(order=order, kind=LedgerEntryKind.REFUND).count() == 1
    assert CashReimbursement.objects.get(pk=item.pk).events.count() == 2


@pytest.mark.django_db
def test_legacy_html_console_and_csrf_guards_preserved(finance_actor, dispatch, assigned, picked_up):
    fin_client, _, fin_grant = finance_actor
    order = dispatch[0].order
    ops, _, other = _platform_cookie_client("cr-leg-ops@example.test", operations=True)
    assert (
        ops.post(
            "/api/v1/staff/order-actions",
            {
                "grant_id": other.pk,
                "action": "authorize_cash",
                "order_id": str(order.pk),
                "amount": "20.00",
                "reason": "Service adjustment",
            },
            content_type="application/json",
        ).status_code
        == 200
    )
    assert deliver(*assigned, picked_up, cash_collected="20.00").status_code == 200

    html = fin_client.get(LEGACY_CASH_URL, HTTP_ACCEPT="text/html")
    assert html.status_code == 302
    assert html["Location"] == "/admin/cash-reimbursements"
    assert {"private", "no-store"} <= {d.strip() for d in html["Cache-Control"].split(",")}
    assert "Accept" in html["Vary"] and "Cookie" in html["Vary"]

    csrf_client = Client(enforce_csrf_checks=True)
    csrf_client.cookies = fin_client.cookies
    denied = csrf_client.post(LEGACY_CASH_URL, _approve_payload(fin_grant, order))
    assert denied.status_code == 403
