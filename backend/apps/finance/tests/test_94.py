from datetime import timedelta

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
    DRIVER_CASES_URL,
    DRIVER_COMPLETE_URL,
    LEDGER_CONSOLE_URL,
    deliver_order_via_http,
    make_customer,
    make_driver,
    use_fast_hasher,
)

pytestmark = pytest.mark.django_db
seeded = catalog_conftest.seeded
ORDERS_CONSOLE_URL = "/api/v1/staff/console/orders"


@pytest.fixture(autouse=True)
def _fast_passwords(settings):
    use_fast_hasher(settings)


def _approve_10_pct(
    finance,
    grant,
    restaurant,
    *,
    currency="ILS",
    delivery_responsibility="merchant",
    fee_allocation="delivery_owner",
):
    return approve_terms_via_http(
        finance,
        grant,
        restaurant,
        currency=currency,
        commission_basis="merchandise_subtotal",
        commission_rate_percent="10.00",
        delivery_responsibility=delivery_responsibility,
        fee_allocation=fee_allocation,
        discount_funding="restaurant",
        rounding_policy="HALF_EVEN",
        effective_immediately=True,
        payout_evidence_ref=f"EVD-{currency}-{delivery_responsibility}",
    )


def test_cash_delivery_recognizes_balanced_10_percent_sale_only_on_delivery(settings, seeded):
    finance, _, grant = finance_staff_client()
    _approve_10_pct(finance, grant, seeded)

    journey = deliver_order_via_http(
        settings,
        seeded,
        payment_method="cash_on_delivery",
        mode="merchant",
        price="100.00",
        fee="0.00",
        complete=False,
    )
    order_ref = journey["order"]["reference"]

    before = finance.get(LEDGER_CONSOLE_URL, {"format": "json", "reference": order_ref})
    assert before.status_code == 200, before.content
    assert before.json()["entries"] == []
    assert before.json()["held_orders"] == []

    completed = post_json(
        journey["driver_client"],
        DRIVER_COMPLETE_URL,
        {
            "grant_id": journey["driver"].grant_id,
            "offer_id": journey["offer_id"],
            "code": journey["delivery_code"],
            "cash_collected": "100.00",
        },
    )
    assert completed.status_code == 200, completed.content

    after = finance.get(LEDGER_CONSOLE_URL, {"format": "json", "reference": order_ref})
    assert after.status_code == 200, after.content
    data = after.json()
    assert len(data["entries"]) == 1
    entry = data["entries"][0]
    assert entry["order_id"] == journey["order"]["id"]
    assert entry["order_reference"] == order_ref
    assert entry["driver_id"] == journey["driver"].pk
    assert entry["currency"] == "ILS"
    assert entry["kind"] == "sale"
    assert entry["original_id"] is None
    assert entry["cash"] == "100.00"
    assert entry["processor"] == "0.00"
    assert entry["restaurant"] == "90.00"
    assert entry["platform"] == "10.00"
    assert entry["driver_amount"] == "0.00"
    assert entry["commission"] == "10.00"
    assert entry["clearance"] == {
        "cash_verified": False,
        "provider_verified": False,
        "disputed": False,
    }
    assert entry["payout_eligible"] is False
    assert entry["hold_reason"] == "cash_unverified"
    assert entry["posted_at"].endswith("+00:00")
    assert entry["evidence"].startswith("delivery_proof:")
    for key in ("order_timeline", "payment_timeline"):
        detail = finance.get(entry["links"][key])
        assert detail.status_code == 302
        assert order_ref in detail["Location"] or "/admin/" in detail["Location"]
        assert "no-store" in detail["Cache-Control"]
    assert data["held_orders"] == []
    assert data["totals_by_currency"]["ILS"] == {
        "cash": "100.00",
        "processor": "0.00",
        "restaurant": "90.00",
        "platform": "10.00",
        "driver_amount": "0.00",
        "commission": "10.00",
    }


@pytest.mark.parametrize("mode", ["merchant", "platform"])
@pytest.mark.parametrize("payment_method", ["cash_on_delivery", "electronic", "apple_pay"])
def test_all_modes_and_payment_methods_separate_funds_and_driver_earnings(
    settings, seeded, mode, payment_method
):
    finance, _, grant = finance_staff_client()
    _approve_10_pct(
        finance,
        grant,
        seeded,
        delivery_responsibility="fulfillment_mode",
        fee_allocation="driver",
    )

    journey = deliver_order_via_http(
        settings,
        seeded,
        payment_method=payment_method,
        mode=mode,
        price="100.00",
        fee="5.00",
    )
    order_ref = journey["order"]["reference"]

    # Replay delivery produces no additional ledger entry or earnings.
    replay_payload = {
        "grant_id": journey["driver"].grant_id,
        "offer_id": journey["offer_id"],
        "code": journey["delivery_code"],
    }
    if payment_method == "cash_on_delivery":
        replay_payload["cash_collected"] = "105.00"
    replay = post_json(journey["driver_client"], DRIVER_COMPLETE_URL, replay_payload)
    assert replay.status_code == 200, replay.content

    resp = finance.get(LEDGER_CONSOLE_URL, {"format": "json", "reference": order_ref})
    assert resp.status_code == 200, resp.content
    data = resp.json()
    assert len(data["entries"]) == 1
    entry = data["entries"][0]
    if payment_method == "cash_on_delivery":
        assert entry["cash"] == "105.00"
        assert entry["processor"] == "0.00"
        assert entry["hold_reason"] == "cash_unverified"
    else:
        assert entry["cash"] == "0.00"
        assert entry["processor"] == "105.00"
        assert entry["hold_reason"] == "provider_unverified"
    assert entry["restaurant"] == "90.00"
    assert entry["platform"] == "10.00"
    assert entry["driver_amount"] == "5.00"
    assert entry["commission"] == "10.00"
    assert entry["driver_id"] == journey["driver"].pk
    assert entry["payout_eligible"] is False
    assert data["totals_by_currency"]["ILS"]["driver_amount"] == "5.00"


def test_prospective_terms_change_does_not_alter_posted_ledger_entry(settings, seeded):
    finance, _, grant = finance_staff_client()
    _approve_10_pct(finance, grant, seeded)

    journey = deliver_order_via_http(settings, seeded, price="100.00", fee="0.00")
    order_ref = journey["order"]["reference"]

    approve_terms_via_http(
        finance,
        grant,
        seeded,
        currency="ILS",
        commission_basis="merchandise_subtotal",
        commission_rate_percent="25.00",
        delivery_responsibility="merchant",
        fee_allocation="delivery_owner",
        discount_funding="restaurant",
        effective_from=(timezone.now() + timedelta(minutes=2)).isoformat(),
        payout_evidence_ref="EVD-25",
    )

    data = finance.get(LEDGER_CONSOLE_URL, {"format": "json", "reference": order_ref}).json()
    entry = data["entries"][0]
    assert entry["restaurant"] == "90.00"
    assert entry["platform"] == "10.00"
    assert entry["commission"] == "10.00"


def test_failed_delivery_posts_no_ledger_entry_and_is_not_eligible(settings, seeded):
    finance, _, grant = finance_staff_client()
    _approve_10_pct(finance, grant, seeded)
    ops, _, ops_grant = staff_cookie_client("ops-fail@example.test", operations=True)

    journey = deliver_order_via_http(
        settings,
        seeded,
        payment_method="cash_on_delivery",
        mode="merchant",
        price="100.00",
        fee="0.00",
        complete=False,
    )
    reported = post_json(
        journey["driver_client"],
        DRIVER_CASES_URL,
        {
            "grant_id": journey["driver"].grant_id,
            "offer_id": journey["offer_id"],
            "attempt": 1,
            "reason": "unreachable",
            "details": "No answer at door",
        },
    )
    assert reported.status_code == 200, reported.content

    resolved = post_json(
        ops,
        "/api/v1/staff/order-actions",
        {
            "grant_id": ops_grant.pk,
            "action": "resolve_case",
            "case_id": str(reported.json()["case_id"]),
            "decision": "fail",
            "reason": "Customer unreachable",
            "after_pickup": "yes",
        },
    )
    assert resolved.status_code == 200, resolved.content

    order_ref = journey["order"]["reference"]
    data = finance.get(LEDGER_CONSOLE_URL, {"format": "json", "reference": order_ref}).json()
    assert data["entries"] == []
    assert data["held_orders"] == []


@pytest.mark.parametrize("payment_method", ["cash_on_delivery", "electronic"])
def test_missing_terms_are_held_without_blocking_delivery(settings, seeded, payment_method):
    finance, _, _ = finance_staff_client()
    journey = deliver_order_via_http(
        settings,
        seeded,
        payment_method=payment_method,
        mode="merchant",
        price="100.00",
        fee="0.00",
    )
    order_ref = journey["order"]["reference"]
    assert journey["deliver_response"].status_code == 200
    assert journey["receipt"]["order_status"] == "delivered"

    data = finance.get(LEDGER_CONSOLE_URL, {"format": "json", "reference": order_ref}).json()
    assert data["entries"] == []
    assert len(data["held_orders"]) == 1
    held = data["held_orders"][0]
    assert held["order_reference"] == order_ref
    assert held["payout_eligible"] is False
    assert held["hold_reason"] == "no_approved_terms"
    if payment_method == "cash_on_delivery":
        assert held["cash_collected"] == "100.00"
        assert held["processor_funds"] == "0.00"
    else:
        assert held["cash_collected"] is None
        assert held["processor_funds"] == "100.00"
    held_detail = finance.get(held["links"]["order_timeline"])
    assert held_detail.status_code == 302
    assert "no-store" in held_detail["Cache-Control"]


def test_cash_waiver_mismatch_is_held_without_blocking_delivery(settings, seeded):
    finance, _, grant = finance_staff_client()
    _approve_10_pct(finance, grant, seeded)
    ops, _, ops_grant = staff_cookie_client("ops-waive@example.test", operations=True)

    journey = deliver_order_via_http(
        settings,
        seeded,
        payment_method="cash_on_delivery",
        mode="merchant",
        price="100.00",
        fee="0.00",
        complete=False,
    )
    waiver = post_json(
        ops,
        "/api/v1/staff/order-actions",
        {
            "grant_id": ops_grant.pk,
            "action": "authorize_cash",
            "order_id": journey["order"]["id"],
            "amount": "80.00",
            "reason": "Partial cash waiver",
        },
    )
    assert waiver.status_code == 200, waiver.content

    completed = post_json(
        journey["driver_client"],
        DRIVER_COMPLETE_URL,
        {
            "grant_id": journey["driver"].grant_id,
            "offer_id": journey["offer_id"],
            "code": journey["delivery_code"],
            "cash_collected": "80.00",
        },
    )
    assert completed.status_code == 200, completed.content

    data = finance.get(
        LEDGER_CONSOLE_URL, {"format": "json", "reference": journey["order"]["reference"]}
    ).json()
    assert data["entries"] == []
    assert len(data["held_orders"]) == 1
    assert data["held_orders"][0]["cash_collected"] == "80.00"
    assert data["held_orders"][0]["hold_reason"] == "ledger_unposted"


def test_auth_rbac_bilingual_console_and_query_validation(settings, seeded):
    settings.CATALOG_CURRENCIES = ["ILS", "USD"]
    assert Client().get(LEDGER_CONSOLE_URL).status_code == 401
    assert Client().get(LEDGER_CONSOLE_URL, {"format": "json"}).status_code == 401

    customer, _, _ = staff_cookie_client("cust-led@example.test", role="customer")
    owner, _, _ = staff_cookie_client(
        "owner-led@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    ops, _, _ = staff_cookie_client("ops-led@example.test", operations=True)
    support, _, _ = staff_cookie_client("sup-led@example.test", support=True)
    admin, _, _ = staff_cookie_client("adm-led@example.test", can_manage=True)
    no_mfa, _, _ = finance_staff_client("nomfa-led@example.test", mfa=False)
    native, _, _, native_headers = staff_cookie_client(
        "nat-led@example.test", finance=True, native=True
    )
    for client in (customer, owner, ops, support, admin, no_mfa):
        assert client.get(LEDGER_CONSOLE_URL).status_code == 403
        assert client.get(LEDGER_CONSOLE_URL, {"format": "json"}).status_code == 403
    assert native.get(LEDGER_CONSOLE_URL, **native_headers).status_code == 403

    fin_en, _, grant = finance_staff_client("fin-en@example.test", language="en")
    fin_ar, _, _ = finance_staff_client("fin-ar@example.test", language="ar")

    _approve_10_pct(fin_en, grant, seeded, currency="ILS")
    customer_reuse = make_customer("multi-buyer@example.test")
    driver_reuse = make_driver(seeded, email="multi-driver@example.test")
    ils = deliver_order_via_http(
        settings, seeded, customer=customer_reuse, driver_device=driver_reuse, currency="ILS"
    )
    held = deliver_order_via_http(
        settings, seeded, customer=customer_reuse, driver_device=driver_reuse, currency="USD"
    )

    # Query param validation
    for params in (
        {"format": "xml"},
        {"currency": "ils"},
        {"kind": "unknown"},
        {"order_id": "not-a-uuid"},
        {"restaurant_id": "not-a-uuid"},
        {"reference": "X" * 25},
        [("reference", "A"), ("reference", "B")],
    ):
        resp = fin_en.get(LEDGER_CONSOLE_URL, params)
        assert resp.status_code == 400, (params, resp.status_code)

    # English and Arabic HTML console navigations redirect unconditionally after retirement.
    html_en = fin_en.get(LEDGER_CONSOLE_URL)
    assert html_en.status_code == 302
    assert html_en["Location"] == "/admin/finance/ledger"
    assert "no-store" in html_en["Cache-Control"]

    html_ar = fin_ar.get(LEDGER_CONSOLE_URL)
    assert html_ar.status_code == 302
    assert html_ar["Location"] == "/admin/finance/ledger"
    assert "no-store" in html_ar["Cache-Control"]

    # Held unposted deliveries remain visible via JSON API.
    all_json = fin_en.get(LEDGER_CONSOLE_URL, {"format": "json"})
    assert all_json.status_code == 200
    assert any(h["order_reference"] == held["order"]["reference"] for h in all_json.json()["held_orders"])

    # Filtered JSON
    filtered = fin_en.get(
        LEDGER_CONSOLE_URL,
        {
            "format": "json",
            "restaurant_id": str(seeded.pk),
            "currency": "ILS",
            "kind": "sale",
            "order_id": ils["order"]["id"],
        },
    )
    assert filtered.status_code == 200
    assert len(filtered.json()["entries"]) == 1
    assert filtered.json()["held_orders"] == []
