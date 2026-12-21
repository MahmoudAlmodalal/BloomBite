"""OpenAPI contract, auth, MFA, privacy, filter, export, and legacy-parity tests for #161."""

import json
import uuid
from datetime import datetime, timedelta

import pytest
from django.test import Client
from jsonschema import Draft202012Validator, FormatChecker

from apps.catalog.tests import conftest as catalog_conftest
from apps.catalog.tests.api.helpers import SPEC
from apps.finance.tests.fixtures import (
    approve_terms_via_http,
    finance_staff_client,
    staff_cookie_client,
)
from apps.finance.tests.journeys import (
    deliver_order_via_http,
    make_customer,
    make_driver,
    use_fast_hasher,
)
from apps.finance.tests.test_95 import _ledger_order

pytestmark = pytest.mark.django_db
seeded = catalog_conftest.seeded
cafe = catalog_conftest.cafe

PERF_URL = "/api/v1/staff/performance"
PERF_EXPORT_URL = "/api/v1/staff/performance/export"
LEGACY_PERF_URL = "/api/v1/staff/console/performance"

SPEC_PERF = "/staff/performance"
SPEC_PERF_EXPORT = "/staff/performance/export"


@pytest.fixture(autouse=True)
def _setup_env(settings):
    settings.CATALOG_CURRENCIES = ["ILS", "USD"]
    use_fast_hasher(settings)


def _validate_response(response, path_key, method, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"].startswith("application/json"), response["Content-Type"]
    cache_directives = {d.strip() for d in response["Cache-Control"].split(",")}
    assert {"private", "no-store"} <= cache_directives, response["Cache-Control"]
    assert response["X-Content-Type-Options"] == "nosniff"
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


def _approve_10_pct(finance, grant, restaurant, *, currency="ILS"):
    return approve_terms_via_http(
        finance,
        grant,
        restaurant,
        currency=currency,
        commission_basis="merchandise_subtotal",
        commission_rate_percent="10.00",
        delivery_responsibility="merchant",
        fee_allocation="delivery_owner",
        discount_funding="restaurant",
        rounding_policy="HALF_EVEN",
        effective_immediately=True,
        payout_evidence_ref=f"EVD-{restaurant.slug}-{currency}",
    )


def _seed_multicurrency(settings, seeded, cafe):
    admin, admin_user, _ = staff_cookie_client("perf-c-adm@example.test", can_manage=True)
    finance, _, fin_grant = finance_staff_client("perf-c-fin@example.test")
    _approve_10_pct(finance, fin_grant, seeded, currency="ILS")
    _approve_10_pct(finance, fin_grant, cafe, currency="USD")

    buyer_email = "perf-private-buyer@example.test"
    customer = make_customer(buyer_email)
    drv_s = make_driver(seeded, email="perf-c-drv-s@example.test")
    drv_c = make_driver(cafe, email="perf-c-drv-c@example.test")

    ord_s = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=drv_s,
        payment_method="electronic",
        currency="ILS",
        price="100.00",
        fee="0.00",
    )
    ord_c = deliver_order_via_http(
        settings,
        cafe,
        customer=customer,
        driver_device=drv_c,
        payment_method="cash_on_delivery",
        currency="USD",
        price="50.00",
        fee="0.00",
    )
    posted_at = datetime.fromisoformat(
        _ledger_order(finance, ord_s["order"]["reference"])["entries"][0]["posted_at"]
    )
    return admin, admin_user, buyer_email, ord_s, ord_c, posted_at


def test_only_mfa_can_manage_cookie_staff_can_access_performance_and_export(seeded):
    anon = Client()
    for url, spec_key in ((PERF_URL, SPEC_PERF), (PERF_EXPORT_URL, SPEC_PERF_EXPORT)):
        _validate_response(anon.get(url), spec_key, "get", 401)

    admin, admin_user, _ = staff_cookie_client("perf-auth-adm@example.test", can_manage=True)
    for url, spec_key in ((PERF_URL, SPEC_PERF), (PERF_EXPORT_URL, SPEC_PERF_EXPORT)):
        _validate_response(
            admin.get(url, HTTP_X_IDENTITY_ID=str(admin_user.pk + 999)),
            spec_key,
            "get",
            401,
        )

    customer, _, _ = staff_cookie_client("perf-auth-cust@example.test", role="customer")
    owner, _, _ = staff_cookie_client(
        "perf-auth-owner@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    _, driver = make_driver(seeded, email="perf-auth-drv@example.test")
    ops, _, _ = staff_cookie_client("perf-auth-ops@example.test", operations=True)
    support, _, _ = staff_cookie_client("perf-auth-sup@example.test", support=True)
    finance, _, _ = staff_cookie_client("perf-auth-fin@example.test", finance=True)
    cashier, _, _ = staff_cookie_client("perf-auth-cash@example.test", cashier=True)
    reconcile, _, _ = staff_cookie_client("perf-auth-rec@example.test", provider_reconcile=True)
    no_mfa, _, _ = staff_cookie_client(
        "perf-auth-nomfa@example.test", can_manage=True, mfa=False
    )
    native, _, _, native_headers = staff_cookie_client(
        "perf-auth-nat@example.test", can_manage=True, native=True
    )

    for denied in (customer, owner, driver, ops, support, finance, cashier, reconcile, no_mfa):
        _validate_response(denied.get(PERF_URL), SPEC_PERF, "get", 403)
        exp = denied.get(PERF_EXPORT_URL)
        _validate_response(exp, SPEC_PERF_EXPORT, "get", 403)
        assert "Content-Disposition" not in exp

    _validate_response(native.get(PERF_URL, **native_headers), SPEC_PERF, "get", 403)
    nat_exp = native.get(PERF_EXPORT_URL, **native_headers)
    _validate_response(nat_exp, SPEC_PERF_EXPORT, "get", 403)
    assert "Content-Disposition" not in nat_exp

    # Read-only surface rejects POST with 405
    _validate_response(_post_json(admin, PERF_URL, {}), SPEC_PERF, "get", 405)
    exp_post = _post_json(admin, PERF_EXPORT_URL, {})
    _validate_response(exp_post, SPEC_PERF_EXPORT, "get", 405)
    assert "Content-Disposition" not in exp_post


def test_query_validation_empty_period_and_export_headers(seeded):
    admin, _, _ = staff_cookie_client("perf-val-adm@example.test", can_manage=True)

    for bad_params in (
        {"start": "9999-12-31"},
        {"start": "0001-01-01T00:00:00+12:00"},
        {"start": "2026-12-01T00:00:00"},
        {"start": "2026-12-05", "end": "2026-12-01"},
        {"currency": "ils"},
        {"restaurant_id": "not-a-uuid"},
        {"order_id": "not-a-uuid"},
        {"reference": "X" * 25},
        {"reference": "BAD\x00REF"},
        {"format": "json"},
        {"page": "1"},
        {"unknown": "1"},
        [("currency", "ILS"), ("currency", "USD")],
    ):
        _validate_response(admin.get(PERF_URL, bad_params), SPEC_PERF, "get", 400)
        exp_err = admin.get(PERF_EXPORT_URL, bad_params)
        _validate_response(exp_err, SPEC_PERF_EXPORT, "get", 400)
        assert "Content-Disposition" not in exp_err

    empty_params = {"start": "2025-01-01", "end": "2025-01-02"}
    data = _validate_response(admin.get(PERF_URL, empty_params), SPEC_PERF, "get", 200)
    assert data["period"] == {
        "start": "2025-01-01T00:00:00+00:00",
        "end": "2025-01-02T00:00:00+00:00",
        "timezone": "UTC",
    }
    assert data["rows"] == []
    assert data["totals_by_currency"] == {}
    assert data["exceptions"] == []
    assert data["currencies"] == ["ILS", "USD"]
    assert data["legacy_url"].startswith(LEGACY_PERF_URL)
    assert "format=json" in data["legacy_json_url"]
    assert data["export_url"].startswith(PERF_EXPORT_URL)

    exp = admin.get(PERF_EXPORT_URL, empty_params)
    exp_data = _validate_response(exp, SPEC_PERF_EXPORT, "get", 200)
    assert exp_data == data
    assert exp["Content-Disposition"] == 'attachment; filename="performance-2025-01-01-2025-01-02.json"'


def test_multicurrency_parity_drilldown_scope_and_privacy(settings, seeded, cafe):
    admin, _, buyer_email, ord_s, ord_c, posted_at = _seed_multicurrency(settings, seeded, cafe)
    start = (posted_at - timedelta(minutes=1)).isoformat()
    end = (posted_at + timedelta(hours=1)).isoformat()

    # Full multi-currency comparison matches authoritative legacy JSON exactly
    legacy = admin.get(LEGACY_PERF_URL, {"start": start, "end": end, "format": "json"}).json()
    api_data = _validate_response(
        admin.get(PERF_URL, {"start": start, "end": end}), SPEC_PERF, "get", 200
    )
    assert set(api_data["totals_by_currency"].keys()) == {"ILS", "USD"}
    for key in ("period", "rows", "totals_by_currency", "exceptions"):
        assert api_data[key] == legacy[key]

    # Export returns identical payload
    exp = admin.get(PERF_EXPORT_URL, {"start": start, "end": end})
    assert _validate_response(exp, SPEC_PERF_EXPORT, "get", 200) == api_data
    assert exp["Content-Disposition"].startswith('attachment; filename="performance-')

    # Currency filter isolates ILS from USD
    ils_only = _validate_response(
        admin.get(PERF_URL, {"start": start, "end": end, "currency": "ILS"}),
        SPEC_PERF,
        "get",
        200,
    )
    assert list(ils_only["totals_by_currency"].keys()) == ["ILS"]
    assert all(row["currency"] == "ILS" for row in ils_only["rows"])

    # Restaurant drill-down matches legacy JSON
    rest_params = {"start": start, "end": end, "restaurant_id": str(seeded.pk)}
    legacy_rest = admin.get(LEGACY_PERF_URL, {**rest_params, "format": "json"}).json()
    api_rest = _validate_response(admin.get(PERF_URL, rest_params), SPEC_PERF, "get", 200)
    assert api_rest["restaurant_detail"] == legacy_rest["restaurant_detail"]

    # Order drill-down by lowercase reference matches legacy JSON and omits PII/payment_url
    ord_params = {
        "start": start,
        "end": end,
        "reference": ord_s["order"]["reference"].lower(),
    }
    legacy_ord = admin.get(LEGACY_PERF_URL, {**ord_params, "format": "json"}).json()
    api_ord = _validate_response(admin.get(PERF_URL, ord_params), SPEC_PERF, "get", 200)
    assert api_ord["order_detail"] == legacy_ord["order_detail"]
    serialized = json.dumps(api_ord)
    assert buyer_email not in serialized
    assert ord_s["order"]["payment_url"] not in serialized

    # Export filename sanitizes reference cleanly
    ref_exp = admin.get(PERF_EXPORT_URL, ord_params)
    assert _validate_response(ref_exp, SPEC_PERF_EXPORT, "get", 200) == api_ord
    assert ref_exp["Content-Disposition"] == (
        f'attachment; filename="performance-{ord_s["order"]["reference"]}.json"'
    )

    # Scope mismatches and unknown identifiers return 404 on both report and export
    missing_uuid = str(uuid.uuid4())
    for bad_scope in (
        {"restaurant_id": missing_uuid},
        {"order_id": missing_uuid},
        {"reference": "BB-00000000"},
        {"restaurant_id": str(cafe.pk), "order_id": ord_s["order"]["id"]},
        {"restaurant_id": str(cafe.pk), "reference": ord_s["order"]["reference"]},
        {"order_id": ord_s["order"]["id"], "reference": ord_c["order"]["reference"]},
        {"currency": "USD", "order_id": ord_s["order"]["id"]},
    ):
        _validate_response(admin.get(PERF_URL, bad_scope), SPEC_PERF, "get", 404)
        bad_exp = admin.get(PERF_EXPORT_URL, bad_scope)
        _validate_response(bad_exp, SPEC_PERF_EXPORT, "get", 404)
        assert "Content-Disposition" not in bad_exp
