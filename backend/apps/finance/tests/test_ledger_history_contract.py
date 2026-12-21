"""OpenAPI contract, auth, MFA, privacy, paging, and export tests for #153."""

import json
import uuid
from datetime import timedelta
from decimal import Decimal

import pytest
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.core import _digest
from apps.accounts.models import LoginSession
from apps.catalog.tests import conftest as catalog_conftest
from apps.catalog.tests.api.helpers import SPEC
from apps.finance.tests.fixtures import (
    approve_terms_via_http,
    finance_staff_client,
    staff_cookie_client,
)
from apps.finance.tests.journeys import (
    LEDGER_CONSOLE_URL,
    deliver_order_via_http,
    make_customer,
    make_driver,
    use_fast_hasher,
)
from apps.orders.payment_models import PaymentAttempt

pytestmark = pytest.mark.django_db
seeded = catalog_conftest.seeded

LEDGER_URL = "/api/v1/staff/ledger"
LEDGER_EXPORT_URL = "/api/v1/staff/ledger/export"
HISTORY_URL = "/api/v1/staff/finance-history"

SPEC_LEDGER = "/staff/ledger"
SPEC_LEDGER_EXPORT = "/staff/ledger/export"
SPEC_HISTORY = "/staff/finance-history"


@pytest.fixture(autouse=True)
def _fast_passwords(settings):
    settings.CATALOG_CURRENCIES = ["ILS", "USD"]
    use_fast_hasher(settings)


def _validate_response(response, path_key, method, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"].startswith("application/json"), response["Content-Type"]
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
    token = f"lh-{user.pk}-{grant.pk}-{int(mfa_verified)}-{int(native)}-{uuid.uuid4().hex[:6]}"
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


def _post_json(client, url, payload, **headers):
    return client.post(url, json.dumps(payload), content_type="application/json", **headers)


def _seed_ledger_fixture(settings, restaurant):
    fin_en, fin_user, fin_grant = finance_staff_client("lh-fin@example.test", language="en")
    approve_terms_via_http(
        fin_en,
        fin_grant,
        restaurant,
        currency="ILS",
        commission_rate_percent="10.0000",
        delivery_responsibility="merchant",
        fee_allocation="delivery_owner",
    )
    customer = make_customer("lh-buyer@example.test")
    driver = make_driver(restaurant, email="lh-driver@example.test")

    first = deliver_order_via_http(
        settings,
        restaurant,
        customer=customer,
        driver_device=driver,
        payment_method="cash_on_delivery",
        price="100.00",
        fee="15.00",
        currency="ILS",
    )
    second = deliver_order_via_http(
        settings,
        restaurant,
        customer=customer,
        driver_device=driver,
        payment_method="cash_on_delivery",
        price="40.00",
        fee="0.00",
        currency="ILS",
    )
    held = deliver_order_via_http(
        settings,
        restaurant,
        customer=customer,
        driver_device=driver,
        payment_method="cash_on_delivery",
        price="50.00",
        fee="0.00",
        currency="USD",
    )
    return fin_en, fin_user, fin_grant, customer[1], first, second, held


def test_auth_scope_mfa_native_and_method_checks(settings, seeded):
    fin, fin_user, fin_grant, buyer_user, first, _, _ = _seed_ledger_fixture(settings, seeded)
    reconcile, _, _ = staff_cookie_client(
        "lh-reconcile@example.test", role="platform", provider_reconcile=True
    )
    ops, _, _ = staff_cookie_client("lh-ops@example.test", role="platform", operations=True)
    support, _, _ = staff_cookie_client("lh-sup@example.test", role="platform", support=True)
    admin, _, _ = staff_cookie_client("lh-adm@example.test", role="platform", can_manage=True)
    cashier, _, _ = staff_cookie_client("lh-cash@example.test", role="platform", cashier=True)
    owner, _, _ = staff_cookie_client(
        "lh-owner@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    customer_client, _, _ = staff_cookie_client("lh-cust@example.test", role="customer")
    no_mfa = _session_client(fin_user, fin_grant, mfa_verified=False)
    native = _session_client(fin_user, fin_grant, mfa_verified=True, native=True)

    order_id = first["order"]["id"]
    missing_id = str(uuid.uuid4())
    anon = Client()

    # Unauthenticated and mismatched X-Identity-ID -> 401
    for url, spec_key in (
        (LEDGER_URL, SPEC_LEDGER),
        (LEDGER_EXPORT_URL, SPEC_LEDGER_EXPORT),
        (f"{HISTORY_URL}?order={order_id}", SPEC_HISTORY),
    ):
        _validate_response(anon.get(url), spec_key, "get", 401)
        _validate_response(
            fin.get(url, HTTP_X_IDENTITY_ID=str(fin_user.pk + 999)),
            spec_key,
            "get",
            401,
        )

    # Disallowed callers -> 403 on ledger, export, and both existing/missing history orders
    for client in (ops, support, admin, cashier, owner, customer_client, no_mfa, native):
        resp_ledger = client.get(LEDGER_URL)
        _validate_response(resp_ledger, SPEC_LEDGER, "get", 403)
        resp_export = client.get(LEDGER_EXPORT_URL)
        _validate_response(resp_export, SPEC_LEDGER_EXPORT, "get", 403)
        assert "Content-Disposition" not in resp_export
        # No existence oracle for inaccessible references
        _validate_response(client.get(HISTORY_URL, {"order": order_id}), SPEC_HISTORY, "get", 403)
        _validate_response(client.get(HISTORY_URL, {"order": missing_id}), SPEC_HISTORY, "get", 403)
        assert client.get(LEDGER_CONSOLE_URL, {"format": "json"}).status_code == 403

    # provider_reconcile-only cannot access ledger/export, can read finance-history without ledger link
    _validate_response(reconcile.get(LEDGER_URL), SPEC_LEDGER, "get", 403)
    rec_export = reconcile.get(LEDGER_EXPORT_URL)
    _validate_response(rec_export, SPEC_LEDGER_EXPORT, "get", 403)
    assert "Content-Disposition" not in rec_export
    rec_hist = _validate_response(
        reconcile.get(HISTORY_URL, {"order": order_id}), SPEC_HISTORY, "get", 200
    )
    assert rec_hist["can_view_ledger"] is False
    assert rec_hist["links"]["ledger_order"] is None
    assert rec_hist["links"]["legacy_ledger_order"] is None
    assert buyer_user.email not in json.dumps(rec_hist)

    # Non-GET methods rejected with 405
    for url, spec_key in (
        (LEDGER_URL, SPEC_LEDGER),
        (LEDGER_EXPORT_URL, SPEC_LEDGER_EXPORT),
        (f"{HISTORY_URL}?order={order_id}", SPEC_HISTORY),
    ):
        _validate_response(_post_json(fin, url, {}), spec_key, "get", 405)


def test_ledger_filters_stable_paging_totals_and_export_parity(settings, seeded):
    fin, _, _, _, first, second, held = _seed_ledger_fixture(settings, seeded)

    # Query validation -> 400 invalid (no Content-Disposition on export errors)
    for params in (
        {"currency": "ils"},
        {"kind": "unknown"},
        {"order_id": "not-a-uuid"},
        {"restaurant_id": "not-a-uuid"},
        {"reference": "X" * 25},
        {"page": "0"},
        {"page": "abc"},
        {"page_size": "51"},
        {"unknown": "1"},
        [("reference", "A"), ("reference", "B")],
    ):
        _validate_response(fin.get(LEDGER_URL, params), SPEC_LEDGER, "get", 400)
        exp_err = fin.get(LEDGER_EXPORT_URL, params)
        _validate_response(exp_err, SPEC_LEDGER_EXPORT, "get", 400)
        assert "Content-Disposition" not in exp_err

    # Unfiltered ledger returns both posted ILS sales and the held USD delivery
    page1 = _validate_response(
        fin.get(LEDGER_URL, {"page": "1", "page_size": "1"}), SPEC_LEDGER, "get", 200
    )
    page2 = _validate_response(
        fin.get(LEDGER_URL, {"page": "2", "page_size": "1"}), SPEC_LEDGER, "get", 200
    )
    assert page1["total_count"] == 2
    assert page1["total_pages"] == 2
    assert page1["has_next"] is True
    assert page1["has_previous"] is False
    assert page2["has_next"] is False
    assert page2["has_previous"] is True
    assert len(page1["entries"]) == 1
    assert len(page2["entries"]) == 1
    assert page1["entries"][0]["id"] != page2["entries"][0]["id"]
    assert {e["order_reference"] for e in (page1["entries"][0], page2["entries"][0])} == {
        first["order"]["reference"],
        second["order"]["reference"],
    }
    assert any(row["order_reference"] == held["order"]["reference"] for row in page1["held_orders"])

    # Exact decimal totals per currency match the sum of all entries in ILS
    all_ils = _validate_response(
        fin.get(LEDGER_URL, {"currency": "ILS", "kind": "sale", "restaurant_id": str(seeded.pk)}),
        SPEC_LEDGER,
        "get",
        200,
    )
    totals = all_ils["totals_by_currency"]["ILS"]
    for field in ("cash", "processor", "restaurant", "platform", "driver_amount", "commission"):
        expected = sum((Decimal(e[field]) for e in all_ils["entries"]), Decimal("0.00"))
        assert Decimal(totals[field]) == expected
    assert (
        Decimal(totals["cash"]) + Decimal(totals["processor"])
        == Decimal(totals["restaurant"])
        + Decimal(totals["platform"])
        + Decimal(totals["driver_amount"])
    )

    # Filtered by refund hides held orders
    refunds = _validate_response(
        fin.get(LEDGER_URL, {"kind": "refund"}), SPEC_LEDGER, "get", 200
    )
    assert refunds["entries"] == []
    assert refunds["held_orders"] == []

    # Export download matches ledger payload and legacy JSON output
    ref = first["order"]["reference"]
    export_resp = fin.get(LEDGER_EXPORT_URL, {"reference": ref.lower()})
    exported = _validate_response(export_resp, SPEC_LEDGER_EXPORT, "get", 200)
    assert export_resp["Content-Disposition"] == f'attachment; filename="ledger-{ref}.json"'
    assert export_resp["X-Content-Type-Options"] == "nosniff"
    filtered = _validate_response(fin.get(LEDGER_URL, {"reference": ref}), SPEC_LEDGER, "get", 200)
    assert exported["entries"] == filtered["entries"]
    assert exported["totals_by_currency"] == filtered["totals_by_currency"]

    legacy = fin.get(LEDGER_CONSOLE_URL, {"format": "json", "reference": ref})
    assert legacy.status_code == 200
    assert legacy["Content-Type"].startswith("application/json")
    assert legacy.json()["entries"] == exported["entries"]
    assert legacy.json()["totals_by_currency"] == exported["totals_by_currency"]


def test_finance_history_contract_and_privacy(settings, seeded):
    fin, fin_user, _, buyer_user, first, _, _ = _seed_ledger_fixture(settings, seeded)
    order_id = first["order"]["id"]

    for params in ({}, {"order": "bad"}, {"order": order_id, "extra": "1"}, [("order", order_id), ("order", order_id)]):
        _validate_response(fin.get(HISTORY_URL, params), SPEC_HISTORY, "get", 400)

    _validate_response(fin.get(HISTORY_URL, {"order": str(uuid.uuid4())}), SPEC_HISTORY, "get", 404)

    data = _validate_response(fin.get(HISTORY_URL, {"order": order_id}), SPEC_HISTORY, "get", 200)
    assert data["order"]["id"] == order_id
    assert data["order"]["reference"] == first["order"]["reference"]
    assert data["order"]["total"] == first["order"]["total"]
    assert data["can_view_ledger"] is True
    assert data["links"]["ledger_order"] == f"/api/v1/staff/ledger?reference={first['order']['reference']}"
    assert len(data["order_events"]) >= 1

    # Ensure sensitive identifiers and emails are absent
    serialized = json.dumps(data)
    assert buyer_user.email not in serialized
    assert fin_user.email not in serialized
    assert "/payments/simulator/" not in serialized
    for attempt in PaymentAttempt.objects.filter(order_id=order_id):
        assert str(attempt.pk) not in serialized
