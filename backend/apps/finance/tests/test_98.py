"""PostgreSQL HTTP boundary tests for restaurant owner/manager statements (#98)."""

import csv
import io
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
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

STATEMENTS_URL = "/api/v1/workspace/statements"
HANDOVERS_URL = "/api/v1/staff/console/handovers"
PROVIDER_URL = "/api/v1/staff/console/provider"
REFUNDS_URL = "/api/v1/staff/console/refunds"
ADJUSTMENTS_URL = "/api/v1/staff/console/adjustments"

pytestmark = pytest.mark.django_db
seeded = catalog_conftest.seeded
create_cafe = catalog_conftest.create_cafe


@pytest.fixture(autouse=True)
def _setup(settings):
    use_fast_hasher(settings)


def _approve_10_pct(
    finance,
    grant,
    restaurant,
    *,
    currency="ILS",
    commission_basis="merchandise_subtotal",
    commission_rate_percent="10.0000",
    delivery_responsibility="merchant",
    fee_allocation="delivery_owner",
    discount_funding="restaurant",
    discount_platform_share_percent="0.0000",
    effective_from=None,
):
    return approve_terms_via_http(
        finance,
        grant,
        restaurant,
        currency=currency,
        commission_basis=commission_basis,
        commission_rate_percent=commission_rate_percent,
        delivery_responsibility=delivery_responsibility,
        fee_allocation=fee_allocation,
        discount_funding=discount_funding,
        discount_platform_share_percent=discount_platform_share_percent,
        rounding_policy="HALF_EVEN",
        effective_from=effective_from,
        effective_immediately=effective_from is None,
        payout_evidence_ref=f"EVD-{currency}-{commission_rate_percent}",
    )


def _window_for(instant):
    start = instant.astimezone(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    end = start + timedelta(days=1)
    return start.date().isoformat(), end.date().isoformat()


def _ledger_json(finance, order_ref):
    resp = finance.get(LEDGER_CONSOLE_URL, {"format": "json", "reference": order_ref})
    assert resp.status_code == 200, resp.content
    return resp.json()


def _record_handover(cashier, grant, order_ref, amount, *, ref, evidence="slip:98"):
    now_iso = timezone.now().replace(microsecond=0).isoformat().replace("+00:00", "Z")
    resp = post_json(
        cashier,
        f"{HANDOVERS_URL}?format=json",
        {
            "grant_id": grant.pk,
            "action": "record_handover",
            "order_reference": order_ref,
            "handover_reference": ref,
            "amount": amount,
            "received_at": now_iso,
            "evidence": evidence,
        },
    )
    assert resp.status_code in (200, 201), resp.content
    return resp.json()


def _import_provider(recon, grant, order_ref, *, currency="ILS", status="settled", report_key=None):
    start, end = _window_for(timezone.now())
    listing = recon.get(
        PROVIDER_URL,
        {"format": "json", "start": start, "end": end, "currency": currency},
    )
    assert listing.status_code == 200, listing.content
    matches = [
        row for row in listing.json()["unreported_expected"] if row["order_reference"] == order_ref
    ]
    assert matches, f"No unreported provider record for {order_ref}: {listing.json()}"
    records = [
        {
            "record_type": row["record_type"],
            "provider_reference": row["provider_reference"],
            "amount": row["expected_amount"],
            "currency": currency,
            "status": "refunded" if row["record_type"] == "refund" else status,
        }
        for row in matches
    ]
    payload = {
        "grant_id": grant.pk,
        "action": "import",
        "start": start,
        "end": end,
        "currency": currency,
        "records": records,
    }
    if report_key:
        payload["report_key"] = report_key
    resp = post_json(recon, f"{PROVIDER_URL}?format=json", payload)
    assert resp.status_code in (200, 201), resp.content
    return resp.json()


def _issue_refund(
    finance, grant, order_ref, amount, *, claim, reason="Partial return", evidence="RF-98"
):
    resp = finance.post(
        REFUNDS_URL,
        {
            "grant_id": grant.pk,
            "reference": order_ref,
            "claim": claim,
            "amount": amount,
            "reason": reason,
            "evidence": evidence,
        },
    )
    assert resp.status_code == 200, resp.content
    return resp


def _post_adjustment(
    finance,
    grant,
    order_ref,
    *,
    adj_ref,
    original_id,
    restaurant,
    platform,
    reason="Promo correction",
    evidence="ADJ-1",
):
    resp = post_json(
        finance,
        f"{ADJUSTMENTS_URL}?format=json",
        {
            "grant_id": grant.pk,
            "reference": order_ref,
            "adjustment_ref": adj_ref,
            "original_id": original_id,
            "cash": "0.00",
            "processor": "0.00",
            "restaurant": restaurant,
            "platform": platform,
            "driver_amount": "0.00",
            "commission": "0.00",
            "reason": reason,
            "evidence": evidence,
        },
    )
    assert resp.status_code == 201, resp.content
    return resp.json()


def test_auth_manager_scope_tenant_isolation_and_cash_10_percent_statement(
    settings, seeded, create_cafe
):
    cafe = create_cafe(currency="ILS")
    finance, _, fin_grant = finance_staff_client("fin-s1@example.test")
    cashier, _, cash_grant = staff_cookie_client("cash-s1@example.test", cashier=True)
    _approve_10_pct(finance, fin_grant, seeded)

    journey = deliver_order_via_http(
        settings,
        seeded,
        payment_method="cash_on_delivery",
        mode="merchant",
        price="100.00",
        fee="0.00",
    )
    order_id = journey["order"]["id"]
    order_ref = journey["order"]["reference"]
    start_date, end_date = _window_for(timezone.now())

    owner, _, owner_grant = staff_cookie_client(
        "owner-s1@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    manager, _, manager_grant = staff_cookie_client(
        "mgr-s1@example.test", role="restaurant", restaurant=seeded, member_role="manager"
    )
    kitchen, _, kitchen_grant = staff_cookie_client(
        "kit-s1@example.test", role="restaurant", restaurant=seeded, member_role="kitchen"
    )
    other_owner, _, other_grant = staff_cookie_client(
        "other-s1@example.test", role="restaurant", restaurant=cafe, member_role="owner"
    )
    customer, _, cust_grant = staff_cookie_client("cust-s1@example.test", role="customer")
    no_mfa, _, nomfa_grant = finance_staff_client("nomfa-s1@example.test", mfa=False)

    base_params = {"start": start_date, "end": end_date, "currency": "ILS", "format": "json"}

    # Unauthenticated -> 401
    assert Client().get(STATEMENTS_URL, base_params).status_code == 401
    assert (
        owner.get(
            STATEMENTS_URL,
            {**base_params, "grant_id": owner_grant.pk, "start": "0001-01-01T00:00:00+12:00"},
        ).status_code
        == 400
    )

    # Wrong roles, kitchen, missing/mismatched grant_id, cross-restaurant -> 403
    for client, g_id in (
        (kitchen, kitchen_grant.pk),
        (customer, cust_grant.pk),
        (journey["driver_client"], journey["driver"].grant_id),
        (finance, fin_grant.pk),
        (no_mfa, nomfa_grant.pk),
    ):
        resp = client.get(STATEMENTS_URL, {**base_params, "grant_id": g_id})
        assert resp.status_code == 403, (g_id, resp.status_code)

    assert owner.get(STATEMENTS_URL, base_params).status_code == 403
    assert owner.get(STATEMENTS_URL, {**base_params, "grant_id": other_grant.pk}).status_code == 403
    assert (
        owner.get(
            STATEMENTS_URL,
            {**base_params, "grant_id": owner_grant.pk, "restaurant_id": str(cafe.pk)},
        ).status_code
        == 403
    )

    # Other restaurant owner sees empty statement, never seeded's order
    other_resp = other_owner.get(STATEMENTS_URL, {**base_params, "grant_id": other_grant.pk})
    assert other_resp.status_code == 200, other_resp.content
    assert other_resp.json()["rows"] == []
    assert other_resp.json()["totals"]["gross_sales"] == "0.00"
    assert other_resp.json()["totals"]["net_payable"] == "0.00"

    # Before verification: 90.00 is held, 0.00 net payable
    for client, g_id in ((owner, owner_grant.pk), (manager, manager_grant.pk)):
        resp = client.get(STATEMENTS_URL, {**base_params, "grant_id": g_id})
        assert resp.status_code == 200, resp.content
        data = resp.json()
        assert data["restaurant"]["id"] == str(seeded.pk)
        assert data["currency"] == "ILS"
        assert data["period"]["timezone"] == "UTC"
        assert data["period"]["cutoff"] == "[start, end)"
        assert (
            data["period"]["start"]
            == datetime.fromisoformat(f"{start_date}T00:00:00+00:00").isoformat()
        )
        assert (
            data["period"]["end"]
            == datetime.fromisoformat(f"{end_date}T00:00:00+00:00").isoformat()
        )
        assert data["totals"]["gross_sales"] == "100.00"
        assert data["totals"]["discount_restaurant"] == "0.00"
        assert data["totals"]["discount_platform"] == "0.00"
        assert data["totals"]["fee_restaurant"] == "0.00"
        assert data["totals"]["commissions"] == "10.00"
        assert data["totals"]["refunds"] == "0.00"
        assert data["totals"]["adjustments"] == "0.00"
        assert data["totals"]["net_total"] == "90.00"
        assert data["totals"]["held_amount"] == "90.00"
        assert data["totals"]["net_payable"] == "0.00"
        assert data["totals"]["unposted_held_total"] == "0.00"
        assert len(data["rows"]) == 1
        assert data["rows"][0]["order_id"] == order_id
        assert data["rows"][0]["payout_eligible"] is False
        assert data["rows"][0]["hold_reason"] == "cash_unverified"

    # Short cash handover keeps the order held
    _record_handover(cashier, cash_grant, order_ref, "40.00", ref="HO-S1-SHORT")
    short = manager.get(STATEMENTS_URL, {**base_params, "grant_id": manager_grant.pk})
    assert short.status_code == 200, short.content
    assert short.json()["totals"]["held_amount"] == "90.00"
    assert short.json()["totals"]["net_payable"] == "0.00"
    assert short.json()["rows"][0]["hold_reason"] == "cash_unverified"

    # Remaining handover clears cash via HTTP and releases 90.00 to net_payable
    _record_handover(cashier, cash_grant, order_ref, "60.00", ref="HO-S1-REST")
    ledger_entry = _ledger_json(finance, order_ref)["entries"][0]
    assert ledger_entry["clearance"]["cash_verified"] is True
    assert ledger_entry["payout_eligible"] is True

    verified = manager.get(STATEMENTS_URL, {**base_params, "grant_id": manager_grant.pk})
    assert verified.status_code == 200, verified.content
    totals = verified.json()["totals"]
    assert totals["net_total"] == "90.00"
    assert totals["held_amount"] == "0.00"
    assert totals["net_payable"] == "90.00"
    assert verified.json()["rows"][0]["payout_eligible"] is True
    assert verified.json()["rows"][0]["hold_reason"] == ""


def test_fees_refunds_adjustments_cutoffs_currency_and_unposted_held(settings, seeded):
    settings.CATALOG_CURRENCIES = ["ILS", "USD"]
    finance, _, fin_grant = finance_staff_client("fin-s2@example.test")
    recon, _, recon_grant = staff_cookie_client("recon-s2@example.test", provider_reconcile=True)
    owner, _, owner_grant = staff_cookie_client(
        "owner-s2@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    customer = make_customer("buyer-s2@example.test")
    driver = make_driver(seeded, email="drv-s2@example.test")

    today_start, today_end = _window_for(timezone.now())

    # Delivered before ILS terms approval -> unposted held ILS order (no_approved_terms)
    j_unposted_ils = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=driver,
        payment_method="cash_on_delivery",
        mode="merchant",
        price="30.00",
        fee="0.00",
        currency="ILS",
    )
    # Delivered in USD with no USD terms -> separate currency unposted held order
    j_usd = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=driver,
        payment_method="cash_on_delivery",
        price="40.00",
        fee="0.00",
        currency="USD",
    )

    _approve_10_pct(
        finance,
        fin_grant,
        seeded,
        currency="ILS",
        commission_basis="merchandise_subtotal",
        commission_rate_percent="10.0000",
        delivery_responsibility="merchant",
        fee_allocation="restaurant",
        discount_funding="shared",
        discount_platform_share_percent="50.0000",
    )

    # Prepaid 100.00 subtotal + 5.00 restaurant fee -> 10.00 commission, 95.00 restaurant.
    j1 = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=driver,
        payment_method="electronic",
        mode="merchant",
        price="100.00",
        fee="5.00",
        currency="ILS",
    )
    o1_id = j1["order"]["id"]
    o1_ref = j1["order"]["reference"]
    _import_provider(recon, recon_grant, o1_ref)

    # Prospective terms change 10% -> 25% must not affect j1.
    approve_terms_via_http(
        finance,
        fin_grant,
        seeded,
        currency="ILS",
        commission_basis="merchandise_subtotal",
        commission_rate_percent="25.0000",
        delivery_responsibility="merchant",
        fee_allocation="restaurant",
        discount_funding="shared",
        discount_platform_share_percent="50.0000",
        effective_from=(timezone.now() + timedelta(hours=2)).isoformat(),
        payout_evidence_ref="EVD-ILS-25",
    )

    # Disputed prepaid order (50.00 subtotal, 5.00 comm, 45.00 restaurant held).
    j_disp = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=driver,
        payment_method="electronic",
        mode="merchant",
        price="50.00",
        fee="0.00",
        currency="ILS",
    )
    disp_ref = j_disp["order"]["reference"]

    # In-flight (undelivered) order must never appear in rows or unposted_held_orders.
    j_inflight = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=driver,
        payment_method="cash_on_delivery",
        price="30.00",
        fee="0.00",
        currency="ILS",
        complete=False,
    )

    _import_provider(recon, recon_grant, disp_ref, currency="ILS", status="disputed")

    j1_ledger = _ledger_json(finance, o1_ref)
    assert j1_ledger["entries"][0]["clearance"]["provider_verified"] is True
    assert j1_ledger["entries"][0]["payout_eligible"] is True
    sale1 = j1_ledger["entries"][0]
    disp_entry = _ledger_json(finance, disp_ref)["entries"][0]
    assert disp_entry["clearance"]["disputed"] is True
    assert disp_entry["hold_reason"] == "disputed"

    # Balanced staff adjustment on j1: +3.00 restaurant, -3.00 platform.
    _post_adjustment(
        finance,
        fin_grant,
        o1_ref,
        adj_ref="ADJ-98-1",
        original_id=sale1["id"],
        restaurant="3.00",
        platform="-3.00",
        reason="Promo correction",
        evidence="ADJ-1",
    )

    # Late 50% partial refund on j1 (52.50 of 105.00 -> -47.50 restaurant, -5.00 commission).
    _issue_refund(
        finance,
        fin_grant,
        o1_ref,
        "52.50",
        claim="RF-98-LATE",
        reason="Late partial refund",
        evidence="RF-LATE",
    )
    _import_provider(recon, recon_grant, o1_ref, currency="ILS", status="settled")

    j1_entries = _ledger_json(finance, o1_ref)["entries"]
    assert [e["kind"] for e in j1_entries] == ["sale", "adjustment", "refund"]
    assert j1_entries[-1]["clearance"]["provider_verified"] is True
    assert j1_entries[-1]["payout_eligible"] is True
    sale1_posted_at = j1_entries[0]["posted_at"]
    refund_posted_at = j1_entries[2]["posted_at"]

    # Exclusive end at sale1_posted_at excludes j1 sale.
    before_sale = owner.get(
        STATEMENTS_URL,
        {
            "grant_id": owner_grant.pk,
            "start": today_start,
            "end": sale1_posted_at,
            "currency": "ILS",
            "format": "json",
        },
    )
    assert before_sale.status_code == 200, before_sale.content
    assert before_sale.json()["rows"] == []

    # P1: [today_start, refund_posted_at) includes j1 sale, j_disp sale, adjustment,
    # and unposted ILS order; excludes refund posted at exact end, USD, and in-flight.
    p1 = owner.get(
        STATEMENTS_URL,
        {
            "grant_id": owner_grant.pk,
            "start": today_start,
            "end": refund_posted_at,
            "currency": "ILS",
            "format": "json",
        },
    )
    assert p1.status_code == 200, p1.content
    p1_data = p1.json()
    p1_totals = p1_data["totals"]
    assert p1_totals["gross_sales"] == "150.00"
    assert p1_totals["discount_restaurant"] == "0.00"
    assert p1_totals["discount_platform"] == "0.00"
    assert p1_totals["discounts_total"] == "0.00"
    assert p1_totals["fee_restaurant"] == "5.00"
    assert p1_totals["fee_platform"] == "0.00"
    assert p1_totals["fee_driver"] == "0.00"
    assert p1_totals["commissions"] == "15.00"
    assert p1_totals["refunds"] == "0.00"
    assert p1_totals["adjustments"] == "3.00"
    # Bridge: 150.00 + 5.00 - 15.00 + 0.00 + 3.00 = 143.00 (45.00 held + 98.00 net payable)
    assert p1_totals["net_total"] == "143.00"
    assert p1_totals["held_amount"] == "45.00"
    assert p1_totals["net_payable"] == "98.00"
    assert p1_totals["unposted_held_total"] == "30.00"
    assert p1_totals["unposted_held_count"] == 1
    assert [row["order_id"] for row in p1_data["unposted_held_orders"]] == [
        j_unposted_ils["order"]["id"]
    ]
    assert p1_data["unposted_held_orders"][0]["hold_reason"] == "no_approved_terms"
    assert p1_data["unposted_held_orders"][0]["total"] == "30.00"
    assert p1_data["unposted_held_orders"][0]["cash_collected"] == "30.00"
    assert j_inflight["order"]["id"] not in [row["order_id"] for row in p1_data["rows"]]
    assert j_inflight["order"]["id"] not in [
        row["order_id"] for row in p1_data["unposted_held_orders"]
    ]
    j1_row = next(
        row for row in p1_data["rows"] if row["order_id"] == o1_id and row["kind"] == "sale"
    )
    assert j1_row["commission"] == "10.00"
    assert j1_row["restaurant_net"] == "95.00"
    detail_params = {
        "grant_id": owner_grant.pk,
        "order_id": o1_id,
        "currency": "ILS",
        "start": today_start,
        "end": refund_posted_at,
    }
    detail = owner.get(STATEMENTS_URL, {**detail_params, "format": "json"}).json()
    assert [r["kind"] for r in detail["entries"]] == ["sale", "adjustment"]
    assert detail["totals"]["net_payable"] == "98.00"
    export = owner.get(STATEMENTS_URL, {**detail_params, "format": "csv"})
    assert list(csv.DictReader(io.StringIO(export.content.decode())))[-1]["net_payable"] == "98.00"

    # P2: [refund_posted_at, today_end) carries the late refund posted at exact start.
    p2 = owner.get(
        STATEMENTS_URL,
        {
            "grant_id": owner_grant.pk,
            "start": refund_posted_at,
            "end": today_end,
            "currency": "ILS",
            "format": "json",
        },
    )
    assert p2.status_code == 200, p2.content
    p2_totals = p2.json()["totals"]
    assert p2_totals["gross_sales"] == "0.00"
    assert p2_totals["commissions"] == "0.00"
    assert p2_totals["commission_adjustments"] == "-5.00"
    assert p2_totals["net_commissions"] == "-5.00"
    assert p2_totals["refunds"] == "-47.50"
    assert p2_totals["net_total"] == "-47.50"
    assert p2_totals["net_payable"] == "-47.50"
    assert p2_totals["held_amount"] == "0.00"
    assert p2_totals["unposted_held_total"] == "0.00"

    # Single-currency USD view sees only the USD unposted held order.
    today_usd = owner.get(
        STATEMENTS_URL,
        {
            "grant_id": owner_grant.pk,
            "start": today_start,
            "end": today_end,
            "currency": "USD",
            "format": "json",
        },
    ).json()
    assert today_usd["rows"] == []
    assert today_usd["totals"]["gross_sales"] == "0.00"
    assert today_usd["totals"]["net_payable"] == "0.00"
    assert today_usd["totals"]["unposted_held_total"] == "40.00"
    assert [row["order_id"] for row in today_usd["unposted_held_orders"]] == [j_usd["order"]["id"]]
    assert today_usd["unposted_held_orders"][0]["hold_reason"] == "no_approved_terms"


def test_order_drilldown_payment_history_privacy_and_cross_restaurant_denial(
    settings, seeded, create_cafe
):
    cafe = create_cafe(currency="ILS")
    finance, _, fin_grant = finance_staff_client("fin-s3@example.test")
    recon, _, recon_grant = staff_cookie_client("recon-s3@example.test", provider_reconcile=True)
    _approve_10_pct(finance, fin_grant, seeded)

    journey = deliver_order_via_http(
        settings,
        seeded,
        payment_method="electronic",
        mode="merchant",
        price="100.00",
        fee="0.00",
        currency="ILS",
    )
    order_id = journey["order"]["id"]
    order_ref = journey["order"]["reference"]

    _issue_refund(
        finance,
        fin_grant,
        order_ref,
        "20.00",
        claim="RF-98-ITEM",
        reason="Item unavailable",
        evidence="RF-ITEM-1",
    )
    _import_provider(recon, recon_grant, order_ref, currency="ILS", status="settled")
    ledger_entries = _ledger_json(finance, order_ref)["entries"]
    assert len(ledger_entries) == 2
    assert all(entry["payout_eligible"] is True for entry in ledger_entries)

    owner, _, owner_grant = staff_cookie_client(
        "owner-s3@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    other_owner, _, other_grant = staff_cookie_client(
        "other-s3@example.test", role="restaurant", restaurant=cafe, member_role="owner"
    )

    # Drill-down by order_id
    by_id = owner.get(
        STATEMENTS_URL,
        {"grant_id": owner_grant.pk, "order_id": order_id, "format": "json"},
    )
    assert by_id.status_code == 200, by_id.content
    detail = by_id.json()
    assert detail["order"]["id"] == order_id
    assert detail["order"]["reference"] == order_ref
    assert detail["order"]["currency"] == "ILS"
    assert detail["terms_snapshot"]["commission_rate_percent"] == "10.0000"
    assert detail["terms_snapshot"]["restaurant_net_amount"] == "90.00"
    assert detail["clearance"]["provider_verified"] is True
    assert detail["clearance"]["payout_eligible"] is True
    assert len(detail["entries"]) == 2
    assert detail["totals"]["gross_sales"] == "100.00"
    assert detail["totals"]["commissions"] == "10.00"
    assert detail["totals"]["refunds"] == "-18.00"
    assert detail["totals"]["net_total"] == "72.00"
    assert detail["totals"]["net_payable"] == "72.00"
    assert detail["totals"]["held_amount"] == "0.00"
    assert len(detail["order_timeline"]) >= 1
    assert any(ev["to_status"] == "delivered" for ev in detail["order_timeline"])
    assert len(detail["payment_history"]["attempts"]) == 1
    assert detail["payment_history"]["attempts"][0]["status"] == "paid"
    assert len(detail["payment_history"]["events"]) >= 1
    assert len(detail["payment_history"]["refunds"]) == 1
    assert detail["payment_history"]["delivery_proof"]["currency"] == "ILS"
    # Privacy: never leak customer PII, session URLs, or digests
    raw = by_id.content.decode()
    assert journey["customer_user"].email not in raw
    assert "code_digest" not in raw
    assert "retry_digest" not in raw
    assert "payment_url" not in raw
    assert "attempt_id" not in raw
    assert "id" not in detail["payment_history"]["attempts"][0]
    for fmt in ("json", "html", "csv"):
        response = owner.get(
            STATEMENTS_URL, {"grant_id": owner_grant.pk, "order_id": order_id, "format": fmt}
        )
        assert response.status_code == 200
        for private in (b"RF-98-ITEM", b"RF-ITEM-1", b"Item unavailable", b"EVD-ILS"):
            assert private not in response.content

    # Drill-down by reference returns matching order
    by_ref = owner.get(
        STATEMENTS_URL,
        {"grant_id": owner_grant.pk, "reference": order_ref.lower(), "format": "json"},
    )
    assert by_ref.status_code == 200, by_ref.content
    assert by_ref.json()["order"]["id"] == order_id

    # Mismatched currency or order_id+reference -> 404
    assert (
        owner.get(
            STATEMENTS_URL,
            {
                "grant_id": owner_grant.pk,
                "order_id": order_id,
                "currency": "USD",
                "format": "json",
            },
        ).status_code
        == 404
    )
    assert (
        owner.get(
            STATEMENTS_URL,
            {
                "grant_id": owner_grant.pk,
                "order_id": order_id,
                "reference": "BB-00000000",
                "format": "json",
            },
        ).status_code
        == 404
    )

    # Cross-restaurant owner denied drill-down by order_id AND reference
    assert (
        other_owner.get(
            STATEMENTS_URL,
            {"grant_id": other_grant.pk, "order_id": order_id, "format": "json"},
        ).status_code
        == 404
    )
    assert (
        other_owner.get(
            STATEMENTS_URL,
            {"grant_id": other_grant.pk, "reference": order_ref, "format": "json"},
        ).status_code
        == 404
    )


def test_csv_export_matches_json_totals_escapes_formulas_and_denies_cross_tenant(
    settings, seeded, create_cafe
):
    cafe = create_cafe(currency="ILS")
    finance, _, fin_grant = finance_staff_client("fin-s4@example.test")
    recon, _, recon_grant = staff_cookie_client("recon-s4@example.test", provider_reconcile=True)

    # Deliver an unposted held order before approving ILS terms.
    unposted = deliver_order_via_http(
        settings,
        seeded,
        payment_method="cash_on_delivery",
        mode="merchant",
        price="25.00",
        fee="0.00",
        currency="ILS",
    )
    unposted_id = unposted["order"]["id"]

    _approve_10_pct(finance, fin_grant, seeded)
    journey = deliver_order_via_http(
        settings,
        seeded,
        payment_method="electronic",
        mode="merchant",
        price="100.00",
        fee="0.00",
        currency="ILS",
    )
    order_id = journey["order"]["id"]
    order_ref = journey["order"]["reference"]

    # Partial refund via HTTP with formula-injection strings in reason and evidence.
    _issue_refund(
        finance,
        fin_grant,
        order_ref,
        "50.00",
        claim="RF-98-CSV",
        reason='=HYPERLINK("http://bad")',
        evidence="+EVD-CSV",
    )
    _import_provider(recon, recon_grant, order_ref, currency="ILS", status="settled")
    assert len(_ledger_json(finance, order_ref)["entries"]) == 2

    owner, _, owner_grant = staff_cookie_client(
        "owner-s4@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    other_owner, _, other_grant = staff_cookie_client(
        "other-s4@example.test", role="restaurant", restaurant=cafe, member_role="owner"
    )

    start_date, end_date = _window_for(timezone.now())
    params = {
        "grant_id": owner_grant.pk,
        "start": start_date,
        "end": end_date,
        "currency": "ILS",
    }
    json_data = owner.get(STATEMENTS_URL, {**params, "format": "json"}).json()
    csv_resp = owner.get(STATEMENTS_URL, {**params, "format": "csv"})
    assert csv_resp.status_code == 200, csv_resp.content
    assert csv_resp["Content-Type"] == "text/csv; charset=utf-8"
    assert csv_resp["Content-Disposition"].startswith('attachment; filename="statement-')
    assert csv_resp["Content-Disposition"].endswith('.csv"')
    assert csv_resp["X-Content-Type-Options"] == "nosniff"
    assert "no-store" in csv_resp["Cache-Control"]

    parsed = list(csv.DictReader(io.StringIO(csv_resp.content.decode("utf-8"))))
    entry_rows = [row for row in parsed if row["row_type"] == "entry"]
    held_rows = [row for row in parsed if row["row_type"] == "unposted_held"]
    total_rows = [row for row in parsed if row["row_type"] == "total"]
    assert len(entry_rows) == len(json_data["rows"]) == 2
    assert len(held_rows) == len(json_data["unposted_held_orders"]) == 1
    assert len(total_rows) == 1

    # Negative money stays raw decimal and private staff input never reaches the CSV.
    refund_csv = next(row for row in entry_rows if row["kind"] == "refund")
    assert refund_csv["refunds"] == "-45.00"
    assert refund_csv["restaurant_net"] == "-45.00"
    assert refund_csv["commission_memo"] == "-5.00"
    assert "reason" not in refund_csv and "evidence" not in refund_csv
    for private in (b"HYPERLINK", b"+EVD-CSV", b"RF-98-CSV"):
        assert private not in csv_resp.content

    # Column-by-column sum parity against JSON totals and CSV total row
    total_row = total_rows[0]
    column_map = {
        "gross_sales": "gross_sales",
        "discount_restaurant": "discount_restaurant",
        "discount_platform": "discount_platform",
        "fee_restaurant": "fee_restaurant",
        "fee_platform": "fee_platform",
        "fee_driver": "fee_driver",
        "commission": "commissions",
        "commission_memo": "net_commissions",
        "refunds": "refunds",
        "adjustments": "adjustments",
        "restaurant_net": "net_total",
        "held_amount": "held_amount",
        "net_payable": "net_payable",
        "cash": "cash",
        "processor": "processor",
        "platform": "platform",
        "driver_amount": "driver_amount",
    }
    for csv_col, json_key in column_map.items():
        summed = sum((Decimal(row[csv_col]) for row in entry_rows), Decimal("0.00"))
        assert format(summed, ".2f") == json_data["totals"][json_key], csv_col
        assert total_row[csv_col] == json_data["totals"][json_key], csv_col

    assert held_rows[0]["order_id"] == unposted_id
    assert held_rows[0]["unposted_total"] == "25.00"
    assert total_row["unposted_total"] == json_data["totals"]["unposted_held_total"] == "25.00"

    # Drill-down CSV parity for this order
    detail_csv = owner.get(
        STATEMENTS_URL,
        {"grant_id": owner_grant.pk, "order_id": order_id, "format": "csv"},
    )
    assert detail_csv.status_code == 200
    assert detail_csv["Content-Type"] == "text/csv; charset=utf-8"
    assert order_ref in detail_csv["Content-Disposition"]
    detail_parsed = list(csv.DictReader(io.StringIO(detail_csv.content.decode("utf-8"))))
    assert [row["kind"] for row in detail_parsed if row["row_type"] == "entry"] == [
        "sale",
        "refund",
    ]
    assert (
        next(row for row in detail_parsed if row["row_type"] == "total")["net_payable"] == "45.00"
    )

    # Cross-restaurant CSV export denied
    assert (
        other_owner.get(
            STATEMENTS_URL,
            {
                "grant_id": other_grant.pk,
                "restaurant_id": str(seeded.pk),
                "start": start_date,
                "end": end_date,
                "currency": "ILS",
                "format": "csv",
            },
        ).status_code
        == 403
    )
    assert (
        other_owner.get(
            STATEMENTS_URL,
            {"grant_id": other_grant.pk, "order_id": order_id, "format": "csv"},
        ).status_code
        == 404
    )


def test_bilingual_html_statement_drilldown_and_query_validation(settings, seeded):
    finance, _, fin_grant = finance_staff_client("fin-s5@example.test")
    _approve_10_pct(finance, fin_grant, seeded)
    journey = deliver_order_via_http(
        settings,
        seeded,
        payment_method="cash_on_delivery",
        mode="merchant",
        price="100.00",
        fee="0.00",
        currency="ILS",
    )
    order_id = journey["order"]["id"]
    order_ref = journey["order"]["reference"]
    owner_en, _, en_grant = staff_cookie_client(
        "owner-en-s5@example.test",
        role="restaurant",
        restaurant=seeded,
        member_role="owner",
        language="en",
    )
    owner_ar, _, ar_grant = staff_cookie_client(
        "owner-ar-s5@example.test",
        role="restaurant",
        restaurant=seeded,
        member_role="owner",
        language="ar",
    )

    start_date, end_date = _window_for(timezone.now())
    base_en = {
        "grant_id": en_grant.pk,
        "start": start_date,
        "end": end_date,
        "currency": "ILS",
    }

    # Invalid query params -> 400
    for params in (
        {**base_en, "start": start_date, "end": ""},
        {"grant_id": en_grant.pk, "start": start_date},
        {"grant_id": en_grant.pk, "end": end_date},
        {**base_en, "start": end_date, "end": start_date},
        {**base_en, "start": start_date, "end": start_date},
        {**base_en, "start": "2026-12-01T00:00:00", "end": "2026-12-02T00:00:00"},
        {**base_en, "currency": "ils"},
        {**base_en, "format": "xml"},
        {**base_en, "page": "0"},
        {**base_en, "page": "abc"},
        {**base_en, "order_id": "not-a-uuid"},
        {**base_en, "restaurant_id": "not-a-uuid"},
        {**base_en, "reference": "X" * 25},
        {**base_en, "unexpected": "1"},
        [("grant_id", str(en_grant.pk)), ("currency", "ILS"), ("currency", "USD")],
    ):
        resp = owner_en.get(STATEMENTS_URL, params)
        assert resp.status_code == 400, (params, resp.status_code)

    # English HTML statement view
    html_en = owner_en.get(STATEMENTS_URL, base_en)
    assert html_en.status_code == 200, html_en.content
    assert html_en["Content-Type"].startswith("text/html")
    assert "no-store" in html_en["Cache-Control"]
    assert "default-src 'none'" in html_en["Content-Security-Policy"]
    assert html_en["X-Frame-Options"] == "DENY"
    body_en = html_en.content.decode()
    assert 'lang="en" dir="ltr"' in body_en
    assert "Restaurant statement" in body_en
    assert "[start, end)" in body_en
    assert "UTC" in body_en
    assert "100.00" in body_en
    assert "10.00" in body_en
    assert "90.00" in body_en
    assert order_ref in body_en
    assert "format=csv" in body_en
    assert "format=json" in body_en
    assert f"order_id={order_id}" in body_en

    # Arabic HTML statement view
    html_ar = owner_ar.get(
        STATEMENTS_URL,
        {"grant_id": ar_grant.pk, "start": start_date, "end": end_date, "currency": "ILS"},
    )
    assert html_ar.status_code == 200, html_ar.content
    body_ar = html_ar.content.decode()
    assert 'lang="ar" dir="rtl"' in body_ar
    assert "كشف حساب المطعم" in body_ar
    assert order_ref in body_ar

    # English HTML drill-down view
    detail_en = owner_en.get(STATEMENTS_URL, {"grant_id": en_grant.pk, "order_id": order_id})
    assert detail_en.status_code == 200, detail_en.content
    assert detail_en["Content-Type"].startswith("text/html")
    detail_body = detail_en.content.decode()
    assert order_ref in detail_body
    assert "Payment history" in detail_body
    assert "Order timeline" in detail_body
    assert "format=csv" in detail_body
    assert "format=json" in detail_body
