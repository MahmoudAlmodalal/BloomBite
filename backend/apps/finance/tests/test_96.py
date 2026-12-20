"""PostgreSQL HTTP boundary tests for driver shift balances and cashier handovers (#96)."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier

import pytest
from django.db import close_old_connections
from django.test import Client
from django.utils import timezone

from apps.catalog.tests import conftest as catalog_conftest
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

pytestmark = pytest.mark.django_db
seeded = catalog_conftest.seeded

DRIVER_BALANCE_URL = "/api/v1/delivery/balance"
HANDOVERS_CONSOLE_URL = "/api/v1/staff/console/handovers"


@pytest.fixture(autouse=True)
def _fast_passwords(settings):
    use_fast_hasher(settings)


def _ledger_sale_entry(finance, order_ref):
    resp = finance.get(LEDGER_CONSOLE_URL, {"format": "json", "reference": order_ref})
    assert resp.status_code == 200, resp.content
    sales = [row for row in resp.json()["entries"] if row["kind"] == "sale"]
    assert len(sales) == 1, resp.json()
    return sales[0]


def _handover_order(cashier, order_ref):
    resp = cashier.get(HANDOVERS_CONSOLE_URL, {"format": "json", "reference": order_ref})
    assert resp.status_code == 200, resp.content
    orders = resp.json()["orders"]
    assert len(orders) == 1, resp.json()
    return orders[0]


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
        payout_evidence_ref=f"EVD-96-{currency}",
    )


def test_driver_balance_separates_earnings_and_cash_owed_for_own_mixed_trips(settings, seeded):
    finance, _, fin_grant = finance_staff_client("fin-96-mix@example.test")
    _approve_driver_fee_terms(finance, fin_grant, seeded, currency="ILS")

    customer = make_customer("cust-96-mix@example.test")
    driver_a, client_a = make_driver(seeded, email="driver-a-96@example.test", name="Driver A")
    driver_b, client_b = make_driver(seeded, email="driver-b-96@example.test", name="Driver B")

    cod_trip = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver_a, client_a),
        payment_method="cash_on_delivery",
        mode="merchant",
        price="100.00",
        fee="5.00",
    )
    prepaid_trip = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver_a, client_a),
        payment_method="electronic",
        mode="merchant",
        price="80.00",
        fee="4.00",
    )
    other_trip = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver_b, client_b),
        payment_method="cash_on_delivery",
        mode="merchant",
        price="50.00",
        fee="3.00",
    )

    today = timezone.now().date()
    tomorrow = today + timedelta(days=1)
    resp = client_a.get(
        DRIVER_BALANCE_URL,
        {
            "grant_id": driver_a.grant_id,
            "start": today.isoformat(),
            "end": tomorrow.isoformat(),
            "currency": "ILS",
        },
    )
    assert resp.status_code == 200, resp.content
    data = resp.json()
    assert data["driver_id"] == driver_a.pk
    assert data["timezone"] == "UTC"
    assert data["start"] == today.isoformat()
    assert data["end"] == tomorrow.isoformat()
    assert len(data["shifts"]) == 1

    shift = data["shifts"][0]
    assert shift["shift_date"] == today.isoformat()
    assert shift["currency"] == "ILS"
    assert shift["trips_count"] == 2
    assert shift["delivery_earnings"] == "9.00"
    assert shift["cash_collected"] == "105.00"
    assert shift["cash_remitted"] == "0.00"
    assert shift["cash_owed"] == "105.00"
    assert shift["shortage"] == "0.00"
    assert shift["disputed_amount"] == "0.00"
    assert shift["earnings_pending_count"] == 0

    refs = {row["order_reference"]: row for row in shift["trips"]}
    assert set(refs) == {cod_trip["order"]["reference"], prepaid_trip["order"]["reference"]}
    assert other_trip["order"]["reference"] not in refs

    assert refs[cod_trip["order"]["reference"]]["delivery_earnings"] == "5.00"
    assert refs[cod_trip["order"]["reference"]]["cash_collected"] == "105.00"
    assert refs[cod_trip["order"]["reference"]]["cash_owed"] == "105.00"
    assert refs[cod_trip["order"]["reference"]]["handover_status"] == "pending"

    assert refs[prepaid_trip["order"]["reference"]]["delivery_earnings"] == "4.00"
    assert refs[prepaid_trip["order"]["reference"]]["cash_collected"] == "0.00"
    assert refs[prepaid_trip["order"]["reference"]]["cash_owed"] == "0.00"
    assert refs[prepaid_trip["order"]["reference"]]["handover_status"] == "not_applicable"

    assert data["totals_by_currency"]["ILS"] == {
        "trips_count": 2,
        "delivery_earnings": "9.00",
        "earnings_pending_count": 0,
        "cash_collected": "105.00",
        "cash_remitted": "0.00",
        "cash_owed": "105.00",
        "shortage": "0.00",
        "disputed_amount": "0.00",
    }

    # Driver B only sees their own trip and shifted window excludes today.
    resp_b = client_b.get(DRIVER_BALANCE_URL, {"grant_id": driver_b.grant_id})
    assert resp_b.status_code == 200, resp_b.content
    assert resp_b.json()["totals_by_currency"]["ILS"]["delivery_earnings"] == "3.00"
    assert resp_b.json()["totals_by_currency"]["ILS"]["cash_owed"] == "53.00"

    empty_window = client_a.get(
        DRIVER_BALANCE_URL,
        {
            "grant_id": driver_a.grant_id,
            "start": (today - timedelta(days=1)).isoformat(),
            "end": today.isoformat(),
        },
    )
    assert empty_window.status_code == 200, empty_window.content
    assert empty_window.json()["shifts"] == []
    assert empty_window.json()["totals_by_currency"] == {}


def test_access_denial_and_query_validation(settings, seeded):
    # Unauthenticated requests rejected.
    assert Client().get(DRIVER_BALANCE_URL).status_code == 401
    assert Client().get(HANDOVERS_CONSOLE_URL).status_code == 401
    assert Client().get(HANDOVERS_CONSOLE_URL, {"format": "json"}).status_code == 401

    customer, _, _ = staff_cookie_client("cust-96-rbac@example.test", role="customer")
    owner, _, _ = staff_cookie_client(
        "owner-96-rbac@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    finance_only, _, _ = finance_staff_client("fin-only-96@example.test")
    ops, _, _ = staff_cookie_client("ops-96-rbac@example.test", operations=True)
    support, _, _ = staff_cookie_client("sup-96-rbac@example.test", support=True)
    admin, _, _ = staff_cookie_client("adm-96-rbac@example.test", can_manage=True)
    cashier_no_mfa, _, _ = staff_cookie_client(
        "cashier-nomfa-96@example.test", cashier=True, mfa=False
    )
    cashier_native, _, _, native_headers = staff_cookie_client(
        "cashier-nat-96@example.test", cashier=True, native=True
    )
    driver, driver_client = make_driver(seeded, email="drv-96-rbac@example.test")

    # Non-drivers denied on driver balance; driver cannot pass another driver's grant_id.
    for client in (customer, owner, finance_only, ops, support, admin):
        assert client.get(DRIVER_BALANCE_URL).status_code == 403
    assert (
        driver_client.get(DRIVER_BALANCE_URL, {"grant_id": driver.grant_id + 999}).status_code
        == 403
    )
    assert driver_client.get(DRIVER_BALANCE_URL).status_code == 403

    # Non-cashiers, finance-only, no-MFA, native bearer, and driver denied on handovers console.
    for client in (customer, owner, finance_only, ops, support, admin, cashier_no_mfa):
        assert client.get(HANDOVERS_CONSOLE_URL).status_code == 403
        assert client.get(HANDOVERS_CONSOLE_URL, {"format": "json"}).status_code == 403
    assert driver_client.get(HANDOVERS_CONSOLE_URL).status_code == 403
    assert cashier_native.get(HANDOVERS_CONSOLE_URL, **native_headers).status_code == 403

    # Invalid query params on driver balance.
    for params in (
        {"grant_id": driver.grant_id, "driver_id": str(driver.pk)},
        {"grant_id": driver.grant_id, "currency": "ils"},
        {"grant_id": driver.grant_id, "start": "2026-12-20", "end": "2026-12-20"},
        {"grant_id": driver.grant_id, "start": "2026-12-21", "end": "2026-12-20"},
        {"grant_id": driver.grant_id, "start": "bad-date"},
        {"grant_id": driver.grant_id, "start": "9999-12-31"},
        {"grant_id": driver.grant_id, "end": "0001-01-01"},
        [("grant_id", str(driver.grant_id)), ("currency", "ILS"), ("currency", "USD")],
    ):
        assert driver_client.get(DRIVER_BALANCE_URL, params).status_code == 400, params

    # Authorized cashier gets bilingual HTML and JSON, plus strict query validation.
    cashier_en, _, _ = staff_cookie_client(
        "cashier-en-96@example.test", language="en", cashier=True
    )
    cashier_ar, _, _ = staff_cookie_client(
        "cashier-ar-96@example.test", language="ar", cashier=True
    )
    for params in (
        {"format": "xml"},
        {"currency": "ils"},
        {"start": "2026-12-21", "end": "2026-12-20"},
        {"start": "bad"},
        {"driver_id": "abc"},
        {"reference": "X" * 25},
        [("reference", "A"), ("reference", "B")],
    ):
        assert cashier_en.get(HANDOVERS_CONSOLE_URL, params).status_code == 400, params

    html_en = cashier_en.get(HANDOVERS_CONSOLE_URL)
    assert html_en.status_code == 200
    assert "no-store" in html_en["Cache-Control"]
    assert "default-src 'none'" in html_en["Content-Security-Policy"]
    body_en = html_en.content.decode()
    assert 'lang="en" dir="ltr"' in body_en
    assert "Cash handovers" in body_en

    html_ar = cashier_ar.get(HANDOVERS_CONSOLE_URL)
    assert html_ar.status_code == 200
    body_ar = html_ar.content.decode()
    assert 'lang="ar" dir="rtl"' in body_ar
    assert "تسليمات النقد" in body_ar

    as_json = cashier_en.get(HANDOVERS_CONSOLE_URL, {"format": "json"})
    assert as_json.status_code == 200
    assert as_json.json()["orders"] == []
    assert as_json.json()["totals_by_currency"] == {}


def test_complete_short_duplicate_handovers_and_prepaid_rejection(settings, seeded):
    finance, _, fin_grant = finance_staff_client("fin-96-hov@example.test")
    _approve_driver_fee_terms(finance, fin_grant, seeded, currency="ILS")
    cashier, _, cash_grant = staff_cookie_client("cashier-96-hov@example.test", cashier=True)
    _, _, other_grant = staff_cookie_client("other-cashier-96@example.test", cashier=True)

    customer = make_customer("cust-96-hov@example.test")
    driver, driver_client = make_driver(seeded, email="drv-96-hov@example.test", name="Tariq")
    cod_full = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="cash_on_delivery",
        price="100.00",
        fee="5.00",
    )
    cod_short = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="cash_on_delivery",
        price="80.00",
        fee="6.00",
    )
    prepaid = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="electronic",
        price="60.00",
        fee="4.00",
    )

    now_iso = timezone.now().replace(microsecond=0).isoformat().replace("+00:00", "Z")
    handover_url_json = f"{HANDOVERS_CONSOLE_URL}?format=json"

    # Finance-only and wrong grant_id cannot record handovers.
    assert (
        post_json(
            finance,
            handover_url_json,
            {
                "grant_id": fin_grant.pk,
                "action": "record_handover",
                "order_reference": cod_full["order"]["reference"],
                "handover_reference": "HOV-DENY-1",
                "amount": "105.00",
                "received_at": now_iso,
                "evidence": "slip:deny",
            },
        ).status_code
        == 403
    )
    assert (
        post_json(
            cashier,
            handover_url_json,
            {
                "grant_id": other_grant.pk,
                "action": "record_handover",
                "order_reference": cod_full["order"]["reference"],
                "handover_reference": "HOV-DENY-2",
                "amount": "105.00",
                "received_at": now_iso,
                "evidence": "slip:deny",
            },
        ).status_code
        == 403
    )

    # Prepaid order rejected for COD handover.
    assert (
        post_json(
            cashier,
            handover_url_json,
            {
                "grant_id": cash_grant.pk,
                "action": "record_handover",
                "order_reference": prepaid["order"]["reference"],
                "handover_reference": "HOV-PREPAID",
                "amount": "64.00",
                "received_at": now_iso,
                "evidence": "slip:prepaid",
            },
        ).status_code
        == 409
    )

    # Before handover, ledger holds cod_full as cash_unverified.
    before_full = _ledger_sale_entry(finance, cod_full["order"]["reference"])
    assert before_full["payout_eligible"] is False
    assert before_full["hold_reason"] == "cash_unverified"
    assert before_full["clearance"]["cash_verified"] is False
    assert before_full["driver_amount"] == "5.00"

    # Record complete handover on cod_full.
    full_payload = {
        "grant_id": cash_grant.pk,
        "action": "record_handover",
        "order_reference": cod_full["order"]["reference"],
        "handover_reference": "HOV-FULL-1",
        "amount": "105.00",
        "received_at": now_iso,
        "evidence": "envelope:E-100",
        "currency": "ILS",
    }
    created = post_json(cashier, handover_url_json, full_payload)
    assert created.status_code == 201, created.content
    assert created.json()["replayed"] is False
    assert created.json()["order"]["cash_remitted"] == "105.00"
    assert created.json()["order"]["cash_owed"] == "0.00"
    assert created.json()["order"]["shortage"] == "0.00"
    assert created.json()["order"]["handover_status"] == "verified"
    assert created.json()["order"]["clearance"]["cash_verified"] is True
    assert created.json()["order"]["payout_eligible"] is True
    after_full = _ledger_sale_entry(finance, cod_full["order"]["reference"])
    assert after_full["payout_eligible"] is True
    assert after_full["hold_reason"] == ""
    assert after_full["clearance"]["cash_verified"] is True

    # Exact retry credits handover once (200 replayed=True).
    replay = post_json(cashier, handover_url_json, full_payload)
    assert replay.status_code == 200, replay.content
    assert replay.json()["replayed"] is True
    assert replay.json()["order"]["cash_remitted"] == "105.00"

    # Reusing reference with different payload or overpaying is rejected.
    conflict = post_json(cashier, handover_url_json, {**full_payload, "amount": "100.00"})
    assert conflict.status_code == 409
    note_conflict = post_json(cashier, handover_url_json, {**full_payload, "notes": "tamper"})
    assert note_conflict.status_code == 409
    overpay = post_json(
        cashier,
        handover_url_json,
        {**full_payload, "handover_reference": "HOV-FULL-2", "amount": "1.00"},
    )
    assert overpay.status_code == 409

    # Record short handover on cod_short (60.00 of 86.00); shortage 26.00 visible, earnings intact.
    short_resp = post_json(
        cashier,
        handover_url_json,
        {
            "grant_id": cash_grant.pk,
            "action": "record_handover",
            "order_reference": cod_short["order"]["reference"],
            "handover_reference": "HOV-SHORT-1",
            "amount": "60.00",
            "received_at": now_iso,
            "evidence": "envelope:E-200",
        },
    )
    assert short_resp.status_code == 201, short_resp.content
    short_order = short_resp.json()["order"]
    assert short_order["cash_collected"] == "86.00"
    assert short_order["cash_remitted"] == "60.00"
    assert short_order["cash_owed"] == "26.00"
    assert short_order["shortage"] == "26.00"
    assert short_order["driver_earnings"] == "6.00"
    assert short_order["handover_status"] == "short"
    assert short_order["clearance"]["cash_verified"] is False
    assert short_order["payout_eligible"] is False
    short_ledger = _ledger_sale_entry(finance, cod_short["order"]["reference"])
    assert short_ledger["payout_eligible"] is False
    assert short_ledger["hold_reason"] == "cash_unverified"
    assert short_ledger["clearance"]["cash_verified"] is False

    # Driver sees full shift totals: earnings 5+6+4=15.00 NEVER offset by 26.00 shortage.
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
    assert bal.status_code == 200, bal.content
    assert bal.json()["totals_by_currency"]["ILS"] == {
        "trips_count": 3,
        "delivery_earnings": "15.00",
        "earnings_pending_count": 0,
        "cash_collected": "191.00",
        "cash_remitted": "165.00",
        "cash_owed": "26.00",
        "shortage": "26.00",
        "disputed_amount": "0.00",
    }

    # Replay and conflicts leave the recorded handover unchanged via HTTP.
    full_order = _handover_order(cashier, cod_full["order"]["reference"])
    assert len(full_order["handovers"]) == 1
    assert full_order["handovers"][0]["reference"] == "HOV-FULL-1"
    assert full_order["handovers"][0]["amount"] == "105.00"
    assert full_order["handovers"][0]["evidence"] == "envelope:E-100"
    assert full_order["handovers"][0]["notes"] == ""

    # Follow-up handover settles the remaining 26.00 and clears cash_verified.
    topup = post_json(
        cashier,
        handover_url_json,
        {
            "grant_id": cash_grant.pk,
            "action": "record_handover",
            "order_reference": cod_short["order"]["reference"],
            "handover_reference": "HOV-SHORT-2",
            "amount": "26.00",
            "received_at": now_iso,
            "evidence": "envelope:E-201",
        },
    )
    assert topup.status_code == 201, topup.content
    assert topup.json()["order"]["cash_remitted"] == "86.00"
    assert topup.json()["order"]["cash_owed"] == "0.00"
    assert topup.json()["order"]["shortage"] == "0.00"
    assert topup.json()["order"]["handover_status"] == "verified"
    assert topup.json()["order"]["clearance"]["cash_verified"] is True
    assert len(topup.json()["order"]["handovers"]) == 2
    settled_ledger = _ledger_sale_entry(finance, cod_short["order"]["reference"])
    assert settled_ledger["payout_eligible"] is True
    assert settled_ledger["hold_reason"] == ""
    assert settled_ledger["clearance"]["cash_verified"] is True


def test_disputed_amounts_stay_on_hold_until_audited_resolution(settings, seeded):
    finance, _, fin_grant = finance_staff_client("fin-96-disp@example.test")
    _approve_driver_fee_terms(finance, fin_grant, seeded, currency="ILS")
    cashier, _, cash_grant = staff_cookie_client("cashier-96-disp@example.test", cashier=True)
    customer = make_customer("cust-96-disp@example.test")
    driver, driver_client = make_driver(seeded, email="drv-96-disp@example.test", name="Nadia")

    cod = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="cash_on_delivery",
        price="100.00",
        fee="7.00",
    )
    prepaid = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="electronic",
        price="50.00",
        fee="3.00",
    )
    now_iso = timezone.now().replace(microsecond=0).isoformat().replace("+00:00", "Z")
    url = f"{HANDOVERS_CONSOLE_URL}?format=json"

    # Prepaid order cannot open a COD cash dispute.
    assert (
        post_json(
            cashier,
            url,
            {
                "grant_id": cash_grant.pk,
                "action": "open_dispute",
                "order_reference": prepaid["order"]["reference"],
                "dispute_reference": "DSP-PREPAID",
                "amount": "10.00",
                "reason": "Wrong order type",
                "evidence": "note:prepaid",
            },
        ).status_code
        == 409
    )

    # Record short handover of 80.00 (shortage 27.00), then dispute 27.00.
    assert (
        post_json(
            cashier,
            url,
            {
                "grant_id": cash_grant.pk,
                "action": "record_handover",
                "order_reference": cod["order"]["reference"],
                "handover_reference": "HOV-DSP-1",
                "amount": "80.00",
                "received_at": now_iso,
                "evidence": "envelope:D-1",
            },
        ).status_code
        == 201
    )

    open_payload = {
        "grant_id": cash_grant.pk,
        "action": "open_dispute",
        "order_reference": cod["order"]["reference"],
        "dispute_reference": "DSP-1",
        "amount": "27.00",
        "reason": "Driver contests missing bill",
        "evidence": "cctv:cam-2",
    }
    opened = post_json(cashier, url, open_payload)
    assert opened.status_code == 201, opened.content
    assert opened.json()["replayed"] is False
    dispute = opened.json()["dispute"]
    assert dispute["status"] == "open"
    assert opened.json()["order"]["disputed_amount"] == "27.00"
    assert opened.json()["order"]["shortage"] == "27.00"
    assert opened.json()["order"]["driver_earnings"] == "7.00"
    assert opened.json()["order"]["handover_status"] == "disputed"
    assert opened.json()["order"]["clearance"]["disputed"] is True
    assert opened.json()["order"]["clearance"]["cash_verified"] is False
    disputed_ledger = _ledger_sale_entry(finance, cod["order"]["reference"])
    assert disputed_ledger["payout_eligible"] is False
    assert disputed_ledger["hold_reason"] == "disputed"
    assert disputed_ledger["clearance"]["disputed"] is True

    # Exact idempotent replay returns 200 without duplicating dispute.
    replayed_open = post_json(cashier, url, open_payload)
    assert replayed_open.status_code == 200, replayed_open.content
    assert replayed_open.json()["replayed"] is True

    # Excess dispute rejected.
    assert (
        post_json(
            cashier,
            url,
            {
                **open_payload,
                "dispute_reference": "DSP-EXCESS",
                "amount": "81.00",
            },
        ).status_code
        == 409
    )

    # Driver balance shows earnings 10.00 separate from cash owed 27.00, shortage 27.00, disputed 27.00.
    today = timezone.now().date()
    bal = driver_client.get(
        DRIVER_BALANCE_URL,
        {
            "grant_id": driver.grant_id,
            "start": today.isoformat(),
            "end": (today + timedelta(days=1)).isoformat(),
        },
    )
    assert bal.status_code == 200
    assert bal.json()["totals_by_currency"]["ILS"] == {
        "trips_count": 2,
        "delivery_earnings": "10.00",
        "earnings_pending_count": 0,
        "cash_collected": "107.00",
        "cash_remitted": "80.00",
        "cash_owed": "27.00",
        "shortage": "27.00",
        "disputed_amount": "27.00",
    }

    # Cannot mark dispute "cleared" while shortage remains.
    assert (
        post_json(
            cashier,
            url,
            {
                "grant_id": cash_grant.pk,
                "action": "resolve_dispute",
                "dispute_id": dispute["id"],
                "revision": dispute["revision"],
                "resolution": "cleared",
                "reason": "Premature close",
                "evidence": "memo:bad",
            },
        ).status_code
        == 409
    )

    # Paying remaining 27.00 while dispute is open still holds payout on "disputed".
    topup = post_json(
        cashier,
        url,
        {
            "grant_id": cash_grant.pk,
            "action": "record_handover",
            "order_reference": cod["order"]["reference"],
            "handover_reference": "HOV-DSP-2",
            "amount": "27.00",
            "received_at": now_iso,
            "evidence": "envelope:D-2",
        },
    )
    assert topup.status_code == 201, topup.content
    assert topup.json()["order"]["cash_owed"] == "0.00"
    assert topup.json()["order"]["handover_status"] == "disputed"
    assert topup.json()["order"]["clearance"]["cash_verified"] is False
    still_disputed = _ledger_sale_entry(finance, cod["order"]["reference"])
    assert still_disputed["payout_eligible"] is False
    assert still_disputed["hold_reason"] == "disputed"
    assert still_disputed["clearance"]["disputed"] is True
    assert still_disputed["clearance"]["cash_verified"] is False

    # Audited resolution with reason and evidence clears hold and verifies cash.
    resolve_payload = {
        "grant_id": cash_grant.pk,
        "action": "resolve_dispute",
        "dispute_id": dispute["id"],
        "revision": dispute["revision"],
        "resolution": "cleared",
        "reason": "Remaining cash verified after recount",
        "evidence": "audit:rec-99",
    }
    resolved = post_json(cashier, url, resolve_payload)
    assert resolved.status_code == 200, resolved.content
    assert resolved.json()["replayed"] is False
    assert resolved.json()["dispute"]["status"] == "resolved"
    assert resolved.json()["dispute"]["resolution"] == "cleared"
    assert resolved.json()["order"]["disputed_amount"] == "0.00"
    assert resolved.json()["order"]["handover_status"] == "verified"
    assert resolved.json()["order"]["clearance"]["disputed"] is False
    assert resolved.json()["order"]["clearance"]["cash_verified"] is True
    cleared_ledger = _ledger_sale_entry(finance, cod["order"]["reference"])
    assert cleared_ledger["payout_eligible"] is True
    assert cleared_ledger["hold_reason"] == ""
    assert cleared_ledger["clearance"]["disputed"] is False
    assert cleared_ledger["clearance"]["cash_verified"] is True

    # Exact replay succeeds idempotently; conflicting update rejected without mutating dispute.
    replayed_resolve = post_json(cashier, url, resolve_payload)
    assert replayed_resolve.status_code == 200, replayed_resolve.content
    assert replayed_resolve.json()["replayed"] is True
    assert (
        post_json(cashier, url, {**resolve_payload, "resolution": "upheld_owed"}).status_code == 409
    )
    persisted = _handover_order(cashier, cod["order"]["reference"])
    assert len(persisted["disputes"]) == 1
    assert persisted["disputes"][0]["status"] == "resolved"
    assert persisted["disputes"][0]["resolution"] == "cleared"
    assert persisted["disputes"][0]["reason"] == "Driver contests missing bill"
    assert persisted["disputes"][0]["resolution_reason"] == "Remaining cash verified after recount"
    assert persisted["disputes"][0]["resolution_evidence"] == "audit:rec-99"
    assert persisted["disputes"][0]["revision"] == dispute["revision"] + 1

    # Second COD order: upheld_owed clears dispute hold while keeping shortage visible & unverified.
    cod2 = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="cash_on_delivery",
        price="50.00",
        fee="5.00",
    )
    assert (
        post_json(
            cashier,
            url,
            {
                "grant_id": cash_grant.pk,
                "action": "record_handover",
                "order_reference": cod2["order"]["reference"],
                "handover_reference": "HOV-DSP-3",
                "amount": "40.00",
                "received_at": now_iso,
                "evidence": "envelope:D-3",
            },
        ).status_code
        == 201
    )
    d2 = post_json(
        cashier,
        url,
        {
            "grant_id": cash_grant.pk,
            "action": "open_dispute",
            "order_reference": cod2["order"]["reference"],
            "dispute_reference": "DSP-2",
            "amount": "15.00",
            "reason": "Short envelope",
            "evidence": "photo:env-3",
        },
    ).json()["dispute"]
    upheld = post_json(
        cashier,
        url,
        {
            "grant_id": cash_grant.pk,
            "action": "resolve_dispute",
            "dispute_id": d2["id"],
            "revision": d2["revision"],
            "resolution": "upheld_owed",
            "reason": "Confirmed short; driver still owes 15.00",
            "evidence": "audit:rec-100",
        },
    )
    assert upheld.status_code == 200, upheld.content
    assert upheld.json()["order"]["shortage"] == "15.00"
    assert upheld.json()["order"]["cash_owed"] == "15.00"
    assert upheld.json()["order"]["driver_earnings"] == "5.00"
    assert upheld.json()["order"]["disputed_amount"] == "0.00"
    assert upheld.json()["order"]["clearance"]["disputed"] is False
    assert upheld.json()["order"]["clearance"]["cash_verified"] is False
    upheld_ledger = _ledger_sale_entry(finance, cod2["order"]["reference"])
    assert upheld_ledger["payout_eligible"] is False
    assert upheld_ledger["hold_reason"] == "cash_unverified"
    assert upheld_ledger["clearance"]["disputed"] is False
    assert upheld_ledger["clearance"]["cash_verified"] is False


def test_bilingual_html_console_forms_and_missing_terms_trip(settings, seeded):
    # Delivery without approved terms still tracks cash owed while marking earnings pending.
    customer = make_customer("cust-96-html@example.test")
    driver, driver_client = make_driver(seeded, email="drv-96-html@example.test", name="Sami")
    held = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="cash_on_delivery",
        price="40.00",
        fee="5.00",
    )
    order_ref = held["order"]["reference"]

    today = timezone.now().date()
    bal = driver_client.get(
        DRIVER_BALANCE_URL,
        {
            "grant_id": driver.grant_id,
            "start": today.isoformat(),
            "end": (today + timedelta(days=1)).isoformat(),
        },
    )
    assert bal.status_code == 200
    assert bal.json()["totals_by_currency"]["ILS"]["cash_owed"] == "45.00"
    assert bal.json()["totals_by_currency"]["ILS"]["delivery_earnings"] == "0.00"
    assert bal.json()["totals_by_currency"]["ILS"]["earnings_pending_count"] == 1
    assert bal.json()["shifts"][0]["trips"][0]["delivery_earnings"] is None
    assert bal.json()["shifts"][0]["trips"][0]["earnings_status"] == "pending_terms"

    cashier_en, _, grant_en = staff_cookie_client(
        "cashier-96-html-en@example.test", language="en", cashier=True
    )
    cashier_ar, _, _ = staff_cookie_client(
        "cashier-96-html-ar@example.test", language="ar", cashier=True
    )

    page_en = cashier_en.get(HANDOVERS_CONSOLE_URL, {"reference": order_ref})
    assert page_en.status_code == 200
    body_en = page_en.content.decode()
    assert order_ref in body_en
    assert 'name="action" value="record_handover"' in body_en
    assert 'name="action" value="open_dispute"' in body_en
    assert "Pending terms" in body_en
    order_id = held["order"]["id"]
    order_timeline = f"/api/v1/staff/console/finance-history?order={order_id}#order"
    payment_timeline = f"/api/v1/staff/console/finance-history?order={order_id}#payments"
    ledger_order = f"/api/v1/staff/console/ledger?reference={order_ref}"
    assert order_timeline not in body_en
    assert payment_timeline not in body_en
    assert ledger_order not in body_en
    assert "format=json" in body_en

    finance, _, _ = finance_staff_client("fin-96-html@example.test")
    held_ledger = finance.get(LEDGER_CONSOLE_URL, {"format": "json", "reference": order_ref})
    assert held_ledger.status_code == 200, held_ledger.content
    assert held_ledger.json()["entries"] == []
    held_rows = held_ledger.json()["held_orders"]
    assert len(held_rows) == 1
    assert held_rows[0]["order_reference"] == order_ref
    assert held_rows[0]["payout_eligible"] is False
    assert held_rows[0]["hold_reason"] == "no_approved_terms"
    assert finance.get(order_timeline).status_code == 200
    assert finance.get(payment_timeline).status_code == 200

    posted = cashier_en.post(
        HANDOVERS_CONSOLE_URL,
        {
            "grant_id": grant_en.pk,
            "action": "record_handover",
            "order_reference": order_ref,
            "handover_reference": "HOV-HTML-1",
            "amount": "20.00",
            "received_at": timezone.now().strftime("%Y-%m-%dT%H:%M"),
            "evidence": "envelope:HTML-1",
        },
    )
    assert posted.status_code == 201, posted.content
    posted_body = posted.content.decode()
    assert "Handover recorded." in posted_body
    assert "HOV-HTML-1" in posted_body
    assert "25.00" in posted_body  # shortage visible

    opened = cashier_en.post(
        HANDOVERS_CONSOLE_URL,
        {
            "grant_id": grant_en.pk,
            "action": "open_dispute",
            "order_reference": order_ref,
            "dispute_reference": "DSP-HTML-1",
            "amount": "25.00",
            "reason": "Missing bill in envelope",
            "evidence": "photo:html-1",
        },
    )
    assert opened.status_code == 201, opened.content
    opened_body = opened.content.decode()
    assert "Dispute opened." in opened_body
    assert "DSP-HTML-1" in opened_body
    assert 'name="action" value="resolve_dispute"' in opened_body

    page_ar = cashier_ar.get(HANDOVERS_CONSOLE_URL, {"reference": order_ref})
    assert page_ar.status_code == 200
    body_ar = page_ar.content.decode()
    assert 'lang="ar" dir="rtl"' in body_ar
    assert "تسليمات النقد" in body_ar
    assert "متنازع عليه" in body_ar

    # CSRF enforced on browser POST without token.
    csrf_client = Client(enforce_csrf_checks=True)
    csrf_client.cookies.update(cashier_en.cookies)
    no_csrf = csrf_client.post(
        HANDOVERS_CONSOLE_URL,
        {
            "grant_id": grant_en.pk,
            "action": "record_handover",
            "order_reference": order_ref,
            "handover_reference": "HOV-CSRF-1",
            "amount": "1.00",
            "received_at": timezone.now().strftime("%Y-%m-%dT%H:%M"),
            "evidence": "env:csrf",
        },
    )
    assert no_csrf.status_code == 403


@pytest.mark.django_db(transaction=True)
def test_concurrent_handover_submissions_credit_once(settings, seeded):
    finance, _, fin_grant = finance_staff_client("fin-96-conc@example.test")
    _approve_driver_fee_terms(finance, fin_grant, seeded, currency="ILS")
    cashier, _, cash_grant = staff_cookie_client("cashier-96-conc@example.test", cashier=True)
    cod = deliver_order_via_http(
        settings,
        seeded,
        payment_method="cash_on_delivery",
        price="100.00",
        fee="5.00",
    )
    now_iso = timezone.now().replace(microsecond=0).isoformat().replace("+00:00", "Z")
    cookies = cashier.cookies.copy()
    barrier = Barrier(2)

    def submit(handover_ref):
        close_old_connections()
        try:
            client = Client()
            client.cookies.update(cookies)
            barrier.wait(timeout=10)
            resp = post_json(
                client,
                f"{HANDOVERS_CONSOLE_URL}?format=json",
                {
                    "grant_id": cash_grant.pk,
                    "action": "record_handover",
                    "order_reference": cod["order"]["reference"],
                    "handover_reference": handover_ref,
                    "amount": "105.00",
                    "received_at": now_iso,
                    "evidence": f"slip:{handover_ref}",
                },
            )
            return resp.status_code
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = sorted(pool.map(submit, ["HOV-CONC-1", "HOV-CONC-2"]))

    assert statuses == [201, 409], statuses
    order = _handover_order(cashier, cod["order"]["reference"])
    assert len(order["handovers"]) == 1
    assert order["cash_remitted"] == "105.00"
    assert order["cash_owed"] == "0.00"
    assert order["shortage"] == "0.00"
    assert order["handover_status"] == "verified"
    assert order["clearance"]["cash_verified"] is True
    assert order["payout_eligible"] is True
    sale = _ledger_sale_entry(finance, cod["order"]["reference"])
    assert sale["payout_eligible"] is True
    assert sale["hold_reason"] == ""
    assert sale["clearance"]["cash_verified"] is True
