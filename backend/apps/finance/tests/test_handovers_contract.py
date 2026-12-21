"""OpenAPI contract, auth/MFA/CSRF/scope, handover/dispute, idempotency, and concurrency tests (#156)."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from uuid import uuid4

import pytest
from django.db import close_old_connections
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.catalog.tests import conftest as catalog_conftest
from apps.catalog.tests.api.helpers import SPEC
from apps.finance.handovers_models import CashDispute, CashHandover
from apps.finance.tests.fixtures import (
    approve_terms_via_http,
    finance_staff_client,
    post_json,
    staff_cookie_client,
)
from apps.finance.tests.journeys import (
    LEDGER_CONSOLE_URL,
    deliver_order_via_http,
    make_customer,
    make_driver,
    use_fast_hasher,
)

LIST_URL = "/api/v1/staff/handovers"
RECORDS_URL = "/api/v1/staff/handovers/records"
DISPUTES_URL = "/api/v1/staff/handovers/disputes"
RESOLVE_URL = "/api/v1/staff/handovers/disputes/resolve"
LEGACY_CONSOLE_URL = "/api/v1/staff/console/handovers"
DRIVER_BALANCE_URL = "/api/v1/delivery/balance"

pytestmark = [pytest.mark.django_db]
seeded = catalog_conftest.seeded


@pytest.fixture(autouse=True)
def _fast_passwords(settings):
    use_fast_hasher(settings)


def _check_schema(payload, schema):
    Draft202012Validator(
        {"components": SPEC["components"], **schema}, format_checker=FormatChecker()
    ).validate(payload)


def _validate_response(response, path_key, method, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    cache_directives = {d.strip() for d in response["Cache-Control"].split(",")}
    assert {"private", "no-store"} <= cache_directives, response["Cache-Control"]
    definition = SPEC["paths"][path_key][method]["responses"][str(status)]
    data = response.json()
    _check_schema(data, definition["content"]["application/json"]["schema"])
    return data


def _validate_request(path_key, payload):
    schema = SPEC["paths"][path_key]["post"]["requestBody"]["content"]["application/json"]["schema"]
    _check_schema(payload, schema)


def _approve_driver_fee_terms(finance, grant, restaurant, *, currency="ILS"):
    return approve_terms_via_http(
        finance,
        grant,
        restaurant,
        currency=currency,
        commission_basis="merchandise_subtotal",
        commission_rate_percent="10.00",
        delivery_responsibility="fulfillment_mode",
        fee_allocation="driver",
        discount_funding="restaurant",
        rounding_policy="HALF_EVEN",
        effective_immediately=True,
        payout_evidence_ref=f"EVD-156-{currency}",
    )


def _now_iso():
    return timezone.now().replace(microsecond=0).isoformat().replace("+00:00", "Z")


def test_handovers_api_enforces_auth_mfa_role_scope_native_csrf_and_methods(seeded):
    anon = Client()
    assert _validate_response(anon.get(LIST_URL), "/staff/handovers", "get", 401) == {
        "error": "unauthorized"
    }
    for url, path_key in (
        (RECORDS_URL, "/staff/handovers/records"),
        (DISPUTES_URL, "/staff/handovers/disputes"),
        (RESOLVE_URL, "/staff/handovers/disputes/resolve"),
    ):
        assert _validate_response(post_json(anon, url, {}), path_key, "post", 401) == {
            "error": "unauthorized"
        }

    # Customer denied.
    customer, _, _ = staff_cookie_client("hov156-cust@example.test", role="customer")
    assert _validate_response(customer.get(LIST_URL), "/staff/handovers", "get", 403) == {
        "error": "forbidden"
    }

    # Restaurant owner denied.
    owner, _, _ = staff_cookie_client(
        "hov156-owner@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    assert _validate_response(owner.get(LIST_URL), "/staff/handovers", "get", 403) == {
        "error": "forbidden"
    }

    # Platform cashier without MFA denied.
    no_mfa, _, no_mfa_grant = staff_cookie_client(
        "hov156-nomfa@example.test", mfa=False, cashier=True
    )
    assert _validate_response(no_mfa.get(LIST_URL), "/staff/handovers", "get", 403) == {
        "error": "forbidden"
    }
    assert _validate_response(
        post_json(no_mfa, RECORDS_URL, {"grant_id": no_mfa_grant.pk}),
        "/staff/handovers/records",
        "post",
        403,
    ) == {"error": "forbidden"}

    # Finance-only, manager, support, and provider_reconcile grants denied.
    for idx, flag in enumerate(("finance", "can_manage", "support", "provider_reconcile")):
        client, _, grant = staff_cookie_client(f"hov156-deny-{idx}@example.test", **{flag: True})
        assert _validate_response(client.get(LIST_URL), "/staff/handovers", "get", 403) == {
            "error": "forbidden"
        }
        assert _validate_response(
            post_json(client, DISPUTES_URL, {"grant_id": grant.pk}),
            "/staff/handovers/disputes",
            "post",
            403,
        ) == {"error": "forbidden"}

    # Native bearer session denied even with MFA + cashier=True.
    native_client, _, native_grant, native_headers = staff_cookie_client(
        "hov156-native@example.test", native=True, mfa=True, cashier=True
    )
    assert _validate_response(
        native_client.get(LIST_URL, **native_headers), "/staff/handovers", "get", 403
    ) == {"error": "forbidden"}
    assert _validate_response(
        native_client.post(
            RECORDS_URL,
            {"grant_id": native_grant.pk},
            content_type="application/json",
            **native_headers,
        ),
        "/staff/handovers/records",
        "post",
        403,
    ) == {"error": "forbidden"}

    # Wrong grant_id on POST denied with 403.
    cashier, cashier_user, _ = staff_cookie_client("hov156-ok@example.test", cashier=True)
    _, _, other_grant = staff_cookie_client("hov156-other@example.test", cashier=True)
    assert _validate_response(
        post_json(cashier, RECORDS_URL, {"grant_id": other_grant.pk}),
        "/staff/handovers/records",
        "post",
        403,
    ) == {"error": "forbidden"}

    # Mismatched X-Identity-ID denied with 401.
    assert _validate_response(
        cashier.get(LIST_URL, HTTP_X_IDENTITY_ID=str(cashier_user.pk + 99999)),
        "/staff/handovers",
        "get",
        401,
    ) == {"error": "unauthorized"}

    # Unsupported HTTP methods rejected with 405.
    assert _validate_response(
        post_json(cashier, LIST_URL, {}), "/staff/handovers", "get", 405
    ) == {"error": "method_not_allowed"}
    assert _validate_response(
        cashier.get(RECORDS_URL), "/staff/handovers/records", "post", 405
    ) == {"error": "method_not_allowed"}
    assert _validate_response(
        cashier.get(DISPUTES_URL), "/staff/handovers/disputes", "post", 405
    ) == {"error": "method_not_allowed"}
    assert _validate_response(
        cashier.get(RESOLVE_URL), "/staff/handovers/disputes/resolve", "post", 405
    ) == {"error": "method_not_allowed"}

    # CSRF check enforced on browser POST with enforce_csrf_checks=True.
    csrf_client = Client(enforce_csrf_checks=True)
    bad_csrf = csrf_client.post(RECORDS_URL, {}, content_type="application/json")
    assert bad_csrf.status_code == 403


def test_handovers_query_validation_and_empty_state():
    cashier, _, _ = staff_cookie_client("hov156-empty@example.test", cashier=True)

    empty = _validate_response(cashier.get(LIST_URL), "/staff/handovers", "get", 200)
    assert empty["orders"] == []
    assert empty["totals_by_currency"] == {}
    assert empty["page"] == 1
    assert empty["page_size"] == 25
    assert empty["total_count"] == 0
    assert empty["total_pages"] == 0
    assert empty["has_next"] is False
    assert empty["has_previous"] is False

    today = timezone.now().date()
    invalid_queries = [
        {"unknown": "1"},
        {"format": "html"},
        {"format": "json"},
        {"start": "not-a-date"},
        {"end": "2026-13-01"},
        {"start": today.isoformat(), "end": today.isoformat()},
        {"start": today.isoformat(), "end": (today + timedelta(days=367)).isoformat()},
        {"currency": "ils"},
        {"currency": "US"},
        {"driver_id": "0"},
        {"driver_id": "abc"},
        {"reference": "X" * 25},
        {"page": "0"},
        {"page": "abc"},
        {"page_size": "0"},
        {"page_size": "51"},
        [("reference", "A"), ("reference", "B")],
    ]
    for params in invalid_queries:
        resp = cashier.get(LIST_URL, params)
        assert _validate_response(resp, "/staff/handovers", "get", 400) == {
            "error": "invalid"
        }, params


def test_matching_short_replay_conflict_multicurrency_and_legacy_parity(settings, seeded):
    settings.CATALOG_CURRENCIES = ["ILS", "USD"]
    finance, _, fin_grant = finance_staff_client("fin-156-main@example.test")
    _approve_driver_fee_terms(finance, fin_grant, seeded, currency="ILS")
    cashier, _, cash_grant = staff_cookie_client("cashier-156-main@example.test", cashier=True)
    customer = make_customer("cust-156-main@example.test")
    driver, driver_client = make_driver(seeded, email="drv-156-main@example.test", name="Tariq")

    cod_full = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="cash_on_delivery",
        price="100.00",
        fee="5.00",
        currency="ILS",
    )
    cod_short = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="cash_on_delivery",
        price="80.00",
        fee="6.00",
        currency="ILS",
    )
    prepaid = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="electronic",
        price="60.00",
        fee="4.00",
        currency="ILS",
    )
    _approve_driver_fee_terms(finance, fin_grant, seeded, currency="USD")
    cod_usd = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="cash_on_delivery",
        price="40.00",
        fee="5.00",
        currency="USD",
    )

    now_iso = _now_iso()

    # Exact multi-currency totals remain isolated per currency before any remittance.
    initial = _validate_response(cashier.get(LIST_URL), "/staff/handovers", "get", 200)
    assert initial["total_count"] == 3
    assert set(initial["totals_by_currency"]) == {"ILS", "USD"}
    assert initial["totals_by_currency"]["ILS"]["cash_collected"] == "191.00"
    assert initial["totals_by_currency"]["ILS"]["cash_owed"] == "191.00"
    assert initial["totals_by_currency"]["USD"]["cash_collected"] == "45.00"
    assert initial["totals_by_currency"]["USD"]["cash_owed"] == "45.00"

    # Legacy JSON parity matches new API totals exactly.
    legacy = cashier.get(LEGACY_CONSOLE_URL, {"format": "json"})
    assert legacy.status_code == 200
    assert legacy.json()["totals_by_currency"] == initial["totals_by_currency"]

    # Extra unknown field and missing evidence rejected with 400.
    assert _validate_response(
        post_json(
            cashier,
            RECORDS_URL,
            {
                "grant_id": cash_grant.pk,
                "order_reference": cod_full["order"]["reference"],
                "handover_reference": "HOV-156-BAD",
                "amount": "105.00",
                "received_at": now_iso,
                "evidence": "",
            },
        ),
        "/staff/handovers/records",
        "post",
        400,
    ) == {"error": "invalid"}
    assert _validate_response(
        post_json(
            cashier,
            RECORDS_URL,
            {
                "grant_id": cash_grant.pk,
                "order_reference": cod_full["order"]["reference"],
                "handover_reference": "HOV-156-EXTRA",
                "amount": "105.00",
                "received_at": now_iso,
                "evidence": "env:1",
                "unexpected": True,
            },
        ),
        "/staff/handovers/records",
        "post",
        400,
    ) == {"error": "invalid"}

    # Non-COD, missing order, and currency mismatch rejected cleanly.
    assert _validate_response(
        post_json(
            cashier,
            RECORDS_URL,
            {
                "grant_id": cash_grant.pk,
                "order_reference": prepaid["order"]["reference"],
                "handover_reference": "HOV-156-PREPAID",
                "amount": "64.00",
                "received_at": now_iso,
                "evidence": "slip:prepaid",
            },
        ),
        "/staff/handovers/records",
        "post",
        409,
    ) == {"error": "not_cod_order"}
    assert _validate_response(
        post_json(
            cashier,
            RECORDS_URL,
            {
                "grant_id": cash_grant.pk,
                "order_reference": "BB-00000000",
                "handover_reference": "HOV-156-404",
                "amount": "10.00",
                "received_at": now_iso,
                "evidence": "slip:missing",
            },
        ),
        "/staff/handovers/records",
        "post",
        404,
    ) == {"error": "order_not_found"}
    assert _validate_response(
        post_json(
            cashier,
            RECORDS_URL,
            {
                "grant_id": cash_grant.pk,
                "order_reference": cod_full["order"]["reference"],
                "handover_reference": "HOV-156-CUR",
                "amount": "105.00",
                "received_at": now_iso,
                "evidence": "slip:cur",
                "currency": "USD",
            },
        ),
        "/staff/handovers/records",
        "post",
        409,
    ) == {"error": "currency_mismatch"}

    # Matching full handover verifies order and enables payout eligibility.
    full_payload = {
        "grant_id": cash_grant.pk,
        "order_reference": cod_full["order"]["reference"],
        "handover_reference": "HOV-156-FULL",
        "amount": "105.00",
        "received_at": now_iso,
        "evidence": "envelope:E-156",
        "currency": "ILS",
    }
    _validate_request("/staff/handovers/records", full_payload)
    created = _validate_response(
        post_json(cashier, RECORDS_URL, full_payload), "/staff/handovers/records", "post", 201
    )
    assert created["replayed"] is False
    assert created["order"]["handover_status"] == "verified"
    assert created["order"]["cash_remitted"] == "105.00"
    assert created["order"]["cash_owed"] == "0.00"
    assert created["order"]["clearance"]["cash_verified"] is True
    assert created["order"]["payout_eligible"] is True

    # Exact replay returns 200 without duplicating row.
    replayed = _validate_response(
        post_json(cashier, RECORDS_URL, full_payload), "/staff/handovers/records", "post", 200
    )
    assert replayed["replayed"] is True
    assert CashHandover.objects.filter(reference="HOV-156-FULL").count() == 1

    # Reference conflict and overpayment return 409.
    assert _validate_response(
        post_json(cashier, RECORDS_URL, {**full_payload, "amount": "100.00"}),
        "/staff/handovers/records",
        "post",
        409,
    ) == {"error": "handover_conflict"}
    assert _validate_response(
        post_json(
            cashier,
            RECORDS_URL,
            {**full_payload, "handover_reference": "HOV-156-OVER", "amount": "1.00"},
        ),
        "/staff/handovers/records",
        "post",
        409,
    ) == {"error": "exceeds_cash_collected"}

    # Short handover records exact shortage while keeping driver earnings intact.
    short_resp = _validate_response(
        post_json(
            cashier,
            RECORDS_URL,
            {
                "grant_id": cash_grant.pk,
                "order_reference": cod_short["order"]["reference"],
                "handover_reference": "HOV-156-SHORT",
                "amount": "60.00",
                "received_at": now_iso,
                "evidence": "envelope:S-156",
            },
        ),
        "/staff/handovers/records",
        "post",
        201,
    )
    assert short_resp["order"]["handover_status"] == "short"
    assert short_resp["order"]["shortage"] == "26.00"
    assert short_resp["order"]["cash_owed"] == "26.00"
    assert short_resp["order"]["driver_earnings"] == "6.00"

    # Filtered read verifies USD row untouched and ILS totals exact.
    ils = _validate_response(
        cashier.get(LIST_URL, {"currency": "ILS", "driver_id": str(driver.pk)}),
        "/staff/handovers",
        "get",
        200,
    )
    assert ils["total_count"] == 2
    assert ils["totals_by_currency"] == {
        "ILS": {
            "cash_collected": "191.00",
            "cash_remitted": "165.00",
            "cash_owed": "26.00",
            "shortage": "26.00",
            "disputed_amount": "0.00",
            "driver_earnings": "11.00",
        }
    }
    usd = _validate_response(
        cashier.get(LIST_URL, {"reference": cod_usd["order"]["reference"].lower()}),
        "/staff/handovers",
        "get",
        200,
    )
    assert usd["total_count"] == 1
    assert usd["orders"][0]["currency"] == "USD"
    assert usd["orders"][0]["cash_owed"] == "45.00"

    # Existing Flutter/native driver balance endpoint remains unaffected.
    today = timezone.now().date()
    bal = driver_client.get(
        DRIVER_BALANCE_URL,
        {
            "grant_id": driver.grant_id,
            "start": today.isoformat(),
            "end": (today + timedelta(days=1)).isoformat(),
            "currency": "ILS",
        },
    )
    assert bal.status_code == 200
    assert bal.json()["totals_by_currency"]["ILS"]["cash_owed"] == "26.00"


def test_dispute_lifecycle_reasons_stale_revision_and_resolution(settings, seeded):
    finance, _, fin_grant = finance_staff_client("fin-156-dsp@example.test")
    _approve_driver_fee_terms(finance, fin_grant, seeded, currency="ILS")
    cashier, _, cash_grant = staff_cookie_client("cashier-156-dsp@example.test", cashier=True)
    customer = make_customer("cust-156-dsp@example.test")
    driver, driver_client = make_driver(seeded, email="drv-156-dsp@example.test", name="Rami")

    cod_cleared = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="cash_on_delivery",
        price="100.00",
        fee="7.00",
    )
    cod_upheld = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="cash_on_delivery",
        price="70.00",
        fee="5.00",
    )
    now_iso = _now_iso()

    # Short handover on cod_cleared (80.00 of 107.00 -> shortage 27.00).
    assert _validate_response(
        post_json(
            cashier,
            RECORDS_URL,
            {
                "grant_id": cash_grant.pk,
                "order_reference": cod_cleared["order"]["reference"],
                "handover_reference": "HOV-156-DSP-1",
                "amount": "80.00",
                "received_at": now_iso,
                "evidence": "env:d1",
            },
        ),
        "/staff/handovers/records",
        "post",
        201,
    )

    # Reason and evidence are required.
    assert _validate_response(
        post_json(
            cashier,
            DISPUTES_URL,
            {
                "grant_id": cash_grant.pk,
                "order_reference": cod_cleared["order"]["reference"],
                "dispute_reference": "DSP-156-NO-RSN",
                "amount": "27.00",
                "reason": "   ",
                "evidence": "cctv:1",
            },
        ),
        "/staff/handovers/disputes",
        "post",
        400,
    ) == {"error": "invalid"}

    open_payload = {
        "grant_id": cash_grant.pk,
        "order_reference": cod_cleared["order"]["reference"],
        "dispute_reference": "DSP-156-1",
        "amount": "27.00",
        "reason": "Driver contests missing bill",
        "evidence": "cctv:cam-2",
    }
    _validate_request("/staff/handovers/disputes", open_payload)
    opened = _validate_response(
        post_json(cashier, DISPUTES_URL, open_payload), "/staff/handovers/disputes", "post", 201
    )
    dispute = opened["dispute"]
    assert opened["replayed"] is False
    assert opened["order"]["handover_status"] == "disputed"
    assert opened["order"]["hold_reason"] == "disputed"
    assert opened["order"]["payout_eligible"] is False

    # Replay is idempotent; conflicting payload returns 409.
    assert (
        _validate_response(
            post_json(cashier, DISPUTES_URL, open_payload), "/staff/handovers/disputes", "post", 200
        )["replayed"]
        is True
    )
    assert _validate_response(
        post_json(cashier, DISPUTES_URL, {**open_payload, "amount": "10.00"}),
        "/staff/handovers/disputes",
        "post",
        409,
    ) == {"error": "dispute_conflict"}

    # Missing dispute returns 404; clearing with remaining shortage returns 409 shortage_open.
    assert _validate_response(
        post_json(
            cashier,
            RESOLVE_URL,
            {
                "grant_id": cash_grant.pk,
                "dispute_id": str(uuid4()),
                "revision": 1,
                "resolution": "cleared",
                "reason": "Check",
                "evidence": "ev:0",
            },
        ),
        "/staff/handovers/disputes/resolve",
        "post",
        404,
    ) == {"error": "dispute_not_found"}
    assert _validate_response(
        post_json(
            cashier,
            RESOLVE_URL,
            {
                "grant_id": cash_grant.pk,
                "dispute_id": dispute["id"],
                "revision": dispute["revision"],
                "resolution": "cleared",
                "reason": "Premature close",
                "evidence": "memo:bad",
            },
        ),
        "/staff/handovers/disputes/resolve",
        "post",
        409,
    ) == {"error": "shortage_open"}

    # Remit remaining 27.00 while dispute is open; order stays disputed until resolved.
    topup = _validate_response(
        post_json(
            cashier,
            RECORDS_URL,
            {
                "grant_id": cash_grant.pk,
                "order_reference": cod_cleared["order"]["reference"],
                "handover_reference": "HOV-156-DSP-2",
                "amount": "27.00",
                "received_at": now_iso,
                "evidence": "env:d2",
            },
        ),
        "/staff/handovers/records",
        "post",
        201,
    )
    assert topup["order"]["cash_owed"] == "0.00"
    assert topup["order"]["handover_status"] == "disputed"

    # Stale revision rejected with 409.
    assert _validate_response(
        post_json(
            cashier,
            RESOLVE_URL,
            {
                "grant_id": cash_grant.pk,
                "dispute_id": dispute["id"],
                "revision": dispute["revision"] + 5,
                "resolution": "cleared",
                "reason": "Recount verified",
                "evidence": "audit:rec-1",
            },
        ),
        "/staff/handovers/disputes/resolve",
        "post",
        409,
    ) == {"error": "stale_revision"}

    # Valid resolution clears dispute hold and verifies cash; ledger agrees.
    resolve_payload = {
        "grant_id": cash_grant.pk,
        "dispute_id": dispute["id"],
        "revision": dispute["revision"],
        "resolution": "cleared",
        "reason": "Recount verified",
        "evidence": "audit:rec-1",
    }
    _validate_request("/staff/handovers/disputes/resolve", resolve_payload)
    resolved = _validate_response(
        post_json(cashier, RESOLVE_URL, resolve_payload),
        "/staff/handovers/disputes/resolve",
        "post",
        200,
    )
    assert resolved["replayed"] is False
    assert resolved["dispute"]["status"] == "resolved"
    assert resolved["dispute"]["resolution"] == "cleared"
    assert resolved["order"]["handover_status"] == "verified"
    assert resolved["order"]["clearance"]["cash_verified"] is True
    assert resolved["order"]["payout_eligible"] is True

    ledger_resp = finance.get(
        LEDGER_CONSOLE_URL, {"format": "json", "reference": cod_cleared["order"]["reference"]}
    )
    sale = next(row for row in ledger_resp.json()["entries"] if row["kind"] == "sale")
    assert sale["payout_eligible"] is True

    # Replay succeeds idempotently; conflicting change rejected.
    assert (
        _validate_response(
            post_json(cashier, RESOLVE_URL, resolve_payload),
            "/staff/handovers/disputes/resolve",
            "post",
            200,
        )["replayed"]
        is True
    )
    assert _validate_response(
        post_json(cashier, RESOLVE_URL, {**resolve_payload, "resolution": "upheld_owed"}),
        "/staff/handovers/disputes/resolve",
        "post",
        409,
    ) == {"error": "dispute_conflict"}

    # Second order: upheld_owed clears dispute hold while keeping shortage unverified.
    opened2 = _validate_response(
        post_json(
            cashier,
            DISPUTES_URL,
            {
                "grant_id": cash_grant.pk,
                "order_reference": cod_upheld["order"]["reference"],
                "dispute_reference": "DSP-156-2",
                "amount": "75.00",
                "reason": "Driver reported unremitted shift cash",
                "evidence": "memo:u1",
            },
        ),
        "/staff/handovers/disputes",
        "post",
        201,
    )
    resolved2 = _validate_response(
        post_json(
            cashier,
            RESOLVE_URL,
            {
                "grant_id": cash_grant.pk,
                "dispute_id": opened2["dispute"]["id"],
                "revision": opened2["dispute"]["revision"],
                "resolution": "upheld_owed",
                "reason": "Cash still owed by driver",
                "evidence": "audit:u2",
            },
        ),
        "/staff/handovers/disputes/resolve",
        "post",
        200,
    )
    assert resolved2["dispute"]["resolution"] == "upheld_owed"
    assert resolved2["order"]["clearance"]["disputed"] is False
    assert resolved2["order"]["clearance"]["cash_verified"] is False
    assert resolved2["order"]["cash_owed"] == "75.00"


@pytest.mark.django_db(transaction=True)
def test_concurrent_duplicate_handover_posts_single_record(settings, seeded):
    finance, _, fin_grant = finance_staff_client("fin-156-conc@example.test")
    _approve_driver_fee_terms(finance, fin_grant, seeded, currency="ILS")
    cashier_a, _, grant_a = staff_cookie_client("cashier-156-a@example.test", cashier=True)
    cashier_b, _, grant_b = staff_cookie_client("cashier-156-b@example.test", cashier=True)
    customer = make_customer("cust-156-conc@example.test")
    driver, driver_client = make_driver(seeded, email="drv-156-conc@example.test", name="Omar")

    cod = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="cash_on_delivery",
        price="50.00",
        fee="5.00",
    )
    now_iso = _now_iso()
    barrier = Barrier(2)

    def submit(client, grant_id):
        close_old_connections()
        try:
            barrier.wait(timeout=10)
            return post_json(
                client,
                RECORDS_URL,
                {
                    "grant_id": grant_id,
                    "order_reference": cod["order"]["reference"],
                    "handover_reference": "HOV-156-RACE",
                    "amount": "55.00",
                    "received_at": now_iso,
                    "evidence": "env:race",
                },
            ).status_code
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = sorted(
            pool.map(lambda args: submit(*args), ((cashier_a, grant_a.pk), (cashier_b, grant_b.pk)))
        )

    assert statuses in ([200, 201], [201, 409]), statuses
    assert CashHandover.objects.filter(reference="HOV-156-RACE").count() == 1
    assert CashDispute.objects.filter(order_id=cod["order"]["id"]).count() == 0
