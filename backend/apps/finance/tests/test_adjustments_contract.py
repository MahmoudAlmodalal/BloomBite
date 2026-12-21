"""OpenAPI contract, RBAC, MFA, CSRF, idempotency, concurrency, and currency balance tests for #155."""

import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, timedelta
from threading import Barrier
from uuid import uuid4

import pytest
from django.db import connections
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.catalog.tests import conftest as catalog_conftest
from apps.catalog.tests.api.helpers import SPEC
from apps.finance.ledger import LedgerEntry, LedgerEntryKind
from apps.finance.tests.fixtures import (
    approve_terms_via_http,
    finance_staff_client,
    post_json,
    staff_cookie_client,
)
from apps.finance.tests.journeys import (
    LEDGER_CONSOLE_URL,
    deliver_order_via_http,
    use_fast_hasher,
)

pytestmark = pytest.mark.django_db
seeded = catalog_conftest.seeded

API_URL = "/api/v1/staff/adjustments"
HANDOVERS_URL = "/api/v1/staff/console/handovers"
REFUNDS_URL = "/api/v1/staff/console/refunds"
PATH_KEY = "/staff/adjustments"


@pytest.fixture(autouse=True)
def _setup_env(settings):
    use_fast_hasher(settings)


def validate_response(response, method, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    cache_directives = {d.strip() for d in response["Cache-Control"].split(",")}
    assert {"private", "no-store"} <= cache_directives, response["Cache-Control"]
    definition = SPEC["paths"][PATH_KEY][method]["responses"][str(status)]
    data = response.json()
    Draft202012Validator(
        {
            "components": SPEC["components"],
            **definition["content"]["application/json"]["schema"],
        },
        format_checker=FormatChecker(),
    ).validate(data)
    return data


def _csrf_client(base_client):
    csrf_client = Client(enforce_csrf_checks=True)
    csrf_client.cookies = base_client.cookies
    token = csrf_client.get("/api/v1/auth/csrf").json()["csrfToken"]
    return csrf_client, {"HTTP_X_CSRFTOKEN": token}


def _ledger_order(finance, order_ref):
    resp = finance.get(LEDGER_CONSOLE_URL, {"format": "json", "reference": order_ref})
    assert resp.status_code == 200, resp.content
    return resp.json()


def _verify_cash_handover(order_ref, *, currency="ILS", amount="100.00"):
    cashier, _, cashier_grant = staff_cookie_client(
        f"cashier-155-{uuid4().hex[:8]}@example.test",
        role="platform",
        cashier=True,
    )
    recorded = post_json(
        cashier,
        f"{HANDOVERS_URL}?format=json",
        {
            "grant_id": cashier_grant.pk,
            "action": "record_handover",
            "order_reference": order_ref,
            "handover_reference": f"HOV-155-{order_ref}",
            "amount": amount,
            "currency": currency,
            "received_at": timezone.now().astimezone(UTC).isoformat(),
            "evidence": f"slip:{order_ref}",
        },
    )
    assert recorded.status_code == 201, recorded.content
    return recorded.json()


def _setup_delivered_cod(settings, seeded_restaurant, finance, grant, *, currency="ILS"):
    approve_terms_via_http(
        finance,
        grant,
        seeded_restaurant,
        currency=currency,
        commission_basis="merchandise_subtotal",
        commission_rate_percent="10.00",
        delivery_responsibility="merchant",
        fee_allocation="delivery_owner",
        discount_funding="restaurant",
        rounding_policy="HALF_EVEN",
        effective_immediately=True,
        payout_evidence_ref=f"EVD-155-{currency}",
    )
    journey = deliver_order_via_http(
        settings,
        seeded_restaurant,
        payment_method="cash_on_delivery",
        mode="merchant",
        price="100.00",
        fee="0.00",
        currency=currency,
    )
    order_ref = journey["order"]["reference"]
    _verify_cash_handover(order_ref, currency=currency, amount="100.00")
    sale_entry = next(
        entry for entry in _ledger_order(finance, order_ref)["entries"] if entry["kind"] == "sale"
    )
    return order_ref, sale_entry


def test_auth_rbac_mfa_native_scope_and_csrf(seeded):
    anon = Client()
    validate_response(anon.get(API_URL), "get", 401)
    validate_response(post_json(anon, API_URL, {}), "post", 401)

    customer, _, _ = staff_cookie_client("cust-155@example.test", role="customer")
    owner, _, _ = staff_cookie_client(
        "owner-155@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    ops, _, ops_grant = staff_cookie_client("ops-155@example.test", operations=True)
    support, _, _ = staff_cookie_client("sup-155@example.test", support=True)
    admin, _, _ = staff_cookie_client("adm-155@example.test", can_manage=True)
    no_mfa, _, _ = finance_staff_client("nomfa-155@example.test", mfa=False)
    native, _, _, native_headers = staff_cookie_client(
        "nat-155@example.test", finance=True, native=True
    )

    for client in (customer, owner, ops, support, admin, no_mfa):
        validate_response(client.get(API_URL), "get", 403)
        validate_response(post_json(client, API_URL, {}), "post", 403)

    validate_response(native.get(API_URL, **native_headers), "get", 403)
    validate_response(
        native.post(API_URL, {}, content_type="application/json", **native_headers),
        "post",
        403,
    )

    fin, fin_user, _ = finance_staff_client("fin-scope-155@example.test")
    # Wrong X-Identity-ID rejected with 401.
    validate_response(
        fin.get(API_URL, HTTP_X_IDENTITY_ID=str(fin_user.pk + 999999)),
        "get",
        401,
    )
    # Wrong grant_id on POST rejected with 403.
    validate_response(post_json(fin, API_URL, {"grant_id": ops_grant.pk}), "post", 403)
    # Missing grant_id on POST rejected with 403.
    validate_response(post_json(fin, API_URL, {}), "post", 403)

    # Unsupported method returns 405.
    validate_response(fin.delete(API_URL), "get", 405)

    # Browser POST without CSRF token rejected when CSRF checks are enforced.
    csrf_client, csrf_headers = _csrf_client(fin)
    blocked = csrf_client.post(
        API_URL,
        data=json.dumps({}),
        content_type="application/json",
    )
    assert blocked.status_code == 403
    # With CSRF token, missing grant_id still fails scope guard cleanly with JSON 403.
    validate_response(
        csrf_client.post(
            API_URL,
            data=json.dumps({}),
            content_type="application/json",
            **csrf_headers,
        ),
        "post",
        403,
    )


def test_query_validation_and_bounded_pagination(seeded):
    fin, _, _ = finance_staff_client("fin-query-155@example.test")

    for params in (
        {"unknown": "1"},
        {"format": "json"},
        {"currency": "ils"},
        {"kind": "sale"},
        {"start": "not-a-date"},
        {"start": "2026-12-10", "end": "2026-12-10"},
        {"start": "2026-12-11", "end": "2026-12-10"},
        {"order_id": "bad"},
        {"restaurant_id": "bad"},
        {"reference": "X" * 25},
        {"page": "0"},
        {"page": "abc"},
        {"page": "10001"},
        {"page_size": "0"},
        {"page_size": "51"},
        [("currency", "ILS"), ("currency", "USD")],
    ):
        validate_response(fin.get(API_URL, params), "get", 400)

    empty = validate_response(fin.get(API_URL, {"page": "1", "page_size": "10"}), "get", 200)
    assert empty["entries"] == []
    assert empty["total_count"] == 0
    assert empty["total_pages"] == 0
    assert empty["page"] == 1
    assert empty["page_size"] == 10
    assert empty["has_next"] is False
    assert empty["has_previous"] is False


def test_post_adjustment_balances_history_idempotency_conflict_and_prior_period(settings, seeded):
    fin, _, grant = finance_staff_client("fin-post-155@example.test")
    order_ref, sale_entry = _setup_delivered_cod(settings, seeded, fin, grant, currency="ILS")
    sale_id = sale_entry["id"]

    payload = {
        "grant_id": grant.pk,
        "reference": order_ref,
        "adjustment_ref": "ADJ-155-COMM",
        "original_id": sale_id,
        "cash": "0.00",
        "processor": "0.00",
        "restaurant": "-10.00",
        "platform": "10.00",
        "driver_amount": "0.00",
        "commission": "10.00",
        "reason": "Commission contract correction",
        "evidence": "Addendum-155-A",
    }

    # Unbalanced and zero-value rejected.
    validate_response(post_json(fin, API_URL, {**payload, "platform": "9.00"}), "post", 400)
    validate_response(
        post_json(
            fin,
            API_URL,
            {**payload, "restaurant": "0.00", "platform": "0.00", "commission": "0.00"},
        ),
        "post",
        400,
    )
    # Non-existent order returns 404.
    validate_response(post_json(fin, API_URL, {**payload, "reference": "NOORDER155"}), "post", 404)
    # Fabricated collection rejected with 409.
    validate_response(
        post_json(fin, API_URL, {**payload, "cash": "50.00", "restaurant": "40.00"}),
        "post",
        409,
    )
    # Excess reversal rejected with 409.
    validate_response(
        post_json(
            fin,
            API_URL,
            {
                **payload,
                "adjustment_ref": "ADJ-155-EXCESS",
                "cash": "-100.01",
                "restaurant": "-100.01",
                "platform": "0.00",
                "commission": "0.00",
            },
        ),
        "post",
        409,
    )

    t_split = timezone.now()
    csrf_client, csrf_headers = _csrf_client(fin)
    created = validate_response(
        csrf_client.post(
            API_URL,
            data=json.dumps(payload),
            content_type="application/json",
            **csrf_headers,
        ),
        "post",
        201,
    )
    assert created["duplicate"] is False
    assert created["adjustment"]["original_id"] == sale_id
    assert created["adjustment"]["channel"] == "adjustment"
    assert created["adjustment"]["actor_email"] == "fin-post-155@example.test"
    assert created["adjustment"]["reason"] == "Commission contract correction"
    assert created["adjustment"]["evidence"] == "Addendum-155-A"
    assert created["adjustment"]["history"][0]["actor_email"] == "fin-post-155@example.test"

    # Exact retry returns 200 duplicate=true without creating another row.
    retried = validate_response(
        csrf_client.post(
            API_URL,
            data=json.dumps(payload),
            content_type="application/json",
            **csrf_headers,
        ),
        "post",
        200,
    )
    assert retried["duplicate"] is True
    assert retried["adjustment"]["id"] == created["adjustment"]["id"]

    # Stale / tampered decision with same adjustment_ref rejected with 409.
    stale = validate_response(
        csrf_client.post(
            API_URL,
            data=json.dumps({**payload, "reason": "Tampered after review"}),
            content_type="application/json",
            **csrf_headers,
        ),
        "post",
        409,
    )
    assert stale["error"] == "duplicate_adjustment"

    # Only one adjustment LedgerEntry exists for this order.
    assert (
        LedgerEntry.objects.filter(
            order__reference=order_ref, kind=LedgerEntryKind.ADJUSTMENT
        ).count()
        == 1
    )

    # Read back with UTC window and verify prior_period_correction + balances + clearance intact.
    t_after = timezone.now() + timedelta(seconds=1)
    listed = validate_response(
        fin.get(
            API_URL,
            {
                "reference": order_ref,
                "currency": "ILS",
                "kind": "adjustment",
                "start": t_split.isoformat(),
                "end": t_after.isoformat(),
            },
        ),
        "get",
        200,
    )
    assert listed["total_count"] == 1
    assert listed["entries"][0]["prior_period_correction"] is True
    assert listed["entries"][0]["clearance"] == {
        "cash_verified": True,
        "provider_verified": False,
        "disputed": False,
    }
    assert listed["totals_by_currency"]["ILS"] == {
        "cash": "0.00",
        "processor": "0.00",
        "restaurant": "-10.00",
        "platform": "10.00",
        "driver_amount": "0.00",
        "commission": "10.00",
    }
    (bal,) = listed["balances_by_order"]
    assert bal["net_balance"] == {
        "cash": "100.00",
        "processor": "0.00",
        "restaurant": "80.00",
        "platform": "20.00",
        "driver_amount": "0.00",
        "commission": "20.00",
    }
    assert bal["payout_eligible"] is True

    # Currency isolation: querying USD must not mix ILS totals or entries.
    usd_only = validate_response(
        fin.get(API_URL, {"reference": order_ref, "currency": "USD"}), "get", 200
    )
    assert usd_only["entries"] == []
    assert usd_only["totals_by_currency"] == {}


@pytest.mark.django_db(transaction=True)
def test_concurrent_identical_and_conflicting_retries_produce_single_entry(settings, seeded):
    fin, _, grant = finance_staff_client("fin-race-155@example.test")
    order_ref, sale_entry = _setup_delivered_cod(settings, seeded, fin, grant, currency="ILS")
    sale_id = sale_entry["id"]

    # Identical concurrent retries: at most one creation, all responses 200, 201, or 409.
    shared_payload = {
        "grant_id": grant.pk,
        "reference": order_ref,
        "adjustment_ref": "ADJ-155-RACE",
        "original_id": sale_id,
        "cash": "0.00",
        "processor": "0.00",
        "restaurant": "-5.00",
        "platform": "5.00",
        "driver_amount": "0.00",
        "commission": "5.00",
        "reason": "Concurrent idempotency check",
        "evidence": "Race-155",
    }
    session_token = fin.cookies["bb_session"].value
    barrier = Barrier(2)

    def _submit(payload):
        try:
            client = Client()
            client.cookies["bb_session"] = session_token
            barrier.wait(timeout=10)
            return post_json(client, API_URL, payload)
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(_submit, [shared_payload, shared_payload]))

    statuses = [r.status_code for r in results]
    assert 201 in statuses, statuses
    assert all(code in (200, 201, 409) for code in statuses), statuses
    assert (
        LedgerEntry.objects.filter(
            order__reference=order_ref, reference="adj:ADJ-155-RACE"
        ).count()
        == 1
    )

    # Conflicting concurrent retries with the same adjustment_ref: exactly one wins (201), other 409.
    barrier = Barrier(2)
    conflict_a = {**shared_payload, "adjustment_ref": "ADJ-155-CONF", "reason": "Variant A"}
    conflict_b = {**shared_payload, "adjustment_ref": "ADJ-155-CONF", "reason": "Variant B"}
    with ThreadPoolExecutor(max_workers=2) as pool:
        conflict_results = list(pool.map(_submit, [conflict_a, conflict_b]))

    conflict_statuses = sorted(r.status_code for r in conflict_results)
    assert conflict_statuses == [201, 409], conflict_statuses
    assert (
        LedgerEntry.objects.filter(
            order__reference=order_ref, reference="adj:ADJ-155-CONF"
        ).count()
        == 1
    )
