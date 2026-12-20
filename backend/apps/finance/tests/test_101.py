"""PostgreSQL-backed HTTP tests for platform admin restaurant performance report (#101)."""

from datetime import UTC, datetime, timedelta, timezone

import pytest
from django.test import Client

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
    deliver_order_via_http,
    make_customer,
    make_driver,
    place_order_http,
    setup_delivery_and_item,
    use_fast_hasher,
)
from apps.finance.tests.test_95 import (
    HANDOVERS_URL,
    REFUNDS_URL,
    _ledger_order,
    _verify_cash_handover_via_http,
    _verify_provider_via_http,
)
from apps.finance.tests.test_97 import _attempt_id, _signed_callback

ORDERS_CONSOLE_URL = "/api/v1/staff/console/orders"
ORDERS_CANCEL_URL = "/api/v1/account/orders"

pytestmark = pytest.mark.django_db
seeded = catalog_conftest.seeded
cafe = catalog_conftest.cafe

PERFORMANCE_URL = "/api/v1/staff/console/performance"


@pytest.fixture(autouse=True)
def _setup_env(settings):
    use_fast_hasher(settings)


def test_only_mfa_admin_cookie_staff_can_access_performance_report(seeded):
    anon = Client()
    assert anon.get(PERFORMANCE_URL, {"format": "json"}).status_code == 401

    customer, _, _ = staff_cookie_client("cust-perf@example.test", role="customer")
    owner, _, _ = staff_cookie_client(
        "owner-perf@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    _, driver = make_driver(seeded, email="drv-perf@example.test")
    ops, _, _ = staff_cookie_client("ops-perf@example.test", operations=True)
    support, _, _ = staff_cookie_client("sup-perf@example.test", support=True)
    finance, _, _ = staff_cookie_client("fin-perf@example.test", finance=True)
    no_mfa, _, _ = staff_cookie_client("nomfa-perf@example.test", can_manage=True, mfa=False)
    native, _, _, native_headers = staff_cookie_client(
        "nat-perf@example.test", can_manage=True, native=True
    )

    for client in (customer, owner, driver, ops, support, finance, no_mfa):
        assert client.get(PERFORMANCE_URL, {"format": "json"}).status_code == 403
    assert native.get(PERFORMANCE_URL, {"format": "json"}, **native_headers).status_code == 403

    admin, _, _ = staff_cookie_client("adm-perf@example.test", can_manage=True)
    for start in ("9999-12-31", "0001-01-01T00:00:00+12:00"):
        assert admin.get(PERFORMANCE_URL, {"start": start}).status_code == 400
    resp = admin.get(
        PERFORMANCE_URL,
        {"start": "2026-12-01", "end": "2026-12-02", "format": "json"},
    )
    assert resp.status_code == 200, resp.content
    assert "no-store" in resp["Cache-Control"]
    data = resp.json()
    assert data["period"] == {
        "start": "2026-12-01T00:00:00+00:00",
        "end": "2026-12-02T00:00:00+00:00",
        "timezone": "UTC",
    }
    assert data["rows"] == []
    assert data["totals_by_currency"] == {}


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
        payout_evidence_ref=f"EVD-{restaurant.slug}-{currency}",
    )


def _entry_posted_at(finance, order_ref):
    return datetime.fromisoformat(_ledger_order(finance, order_ref)["entries"][0]["posted_at"])


def test_query_validation_and_utc_half_open_period_boundaries(settings, seeded):
    admin, _, _ = staff_cookie_client("adm-bounds@example.test", can_manage=True)
    finance, _, fin_grant = finance_staff_client("fin-bounds@example.test")
    _approve_10_pct(finance, fin_grant, seeded)

    for params in (
        {"format": "xml"},
        {"currency": "ils"},
        {"currency": "US"},
        {"start": "not-a-date"},
        {"end": "2026-13-01"},
        {"start": "2026-12-01T10:00:00"},
        {"end": "2026-12-02T10:00:00"},
        {"start": "2026-12-02", "end": "2026-12-02"},
        {"start": "2026-12-03", "end": "2026-12-02"},
        {"restaurant_id": "not-a-uuid"},
        {"order_id": "not-a-uuid"},
        {"reference": "X" * 25},
        [("start", "2026-12-01"), ("start", "2026-12-02")],
        [("currency", "ILS"), ("currency", "USD")],
    ):
        resp = admin.get(PERFORMANCE_URL, params)
        assert resp.status_code == 400, (params, resp.status_code, resp.content)

    customer = make_customer("buyer-bounds@example.test")
    driver = make_driver(seeded, email="drv-bounds@example.test")
    order_a = deliver_order_via_http(
        settings, seeded, customer=customer, driver_device=driver, price="100.00", fee="0.00"
    )
    order_b = deliver_order_via_http(
        settings, seeded, customer=customer, driver_device=driver, price="200.00", fee="0.00"
    )
    t_a = _entry_posted_at(finance, order_a["order"]["reference"])
    t_b = _entry_posted_at(finance, order_b["order"]["reference"])
    assert t_a < t_b

    # [t_a, t_b) includes order_a (exact start) and excludes order_b (exact end).
    tz_plus_2 = timezone(timedelta(hours=2))
    first = admin.get(
        PERFORMANCE_URL,
        {
            "start": t_a.astimezone(tz_plus_2).isoformat(),
            "end": t_b.astimezone(tz_plus_2).isoformat(),
            "currency": "ILS",
            "format": "json",
        },
    )
    assert first.status_code == 200, first.content
    d1 = first.json()
    assert d1["period"] == {
        "start": t_a.astimezone(UTC).isoformat(),
        "end": t_b.astimezone(UTC).isoformat(),
        "timezone": "UTC",
    }
    assert len(d1["rows"]) == 1
    assert d1["rows"][0]["delivered_order_count"] == 1
    assert d1["rows"][0]["gross_sales"] == "100.00"
    assert d1["rows"][0]["commission"] == "10.00"

    # [t_b, t_b + 1m) excludes order_a and includes order_b.
    second = admin.get(
        PERFORMANCE_URL,
        {
            "start": t_b.isoformat().replace("+00:00", "Z"),
            "end": (t_b + timedelta(minutes=1)).isoformat().replace("+00:00", "Z"),
            "currency": "ILS",
            "format": "json",
        },
    )
    assert second.status_code == 200, second.content
    d2 = second.json()
    assert len(d2["rows"]) == 1
    assert d2["rows"][0]["delivered_order_count"] == 1
    assert d2["rows"][0]["gross_sales"] == "200.00"
    assert d2["rows"][0]["commission"] == "20.00"


def _refund_half(finance, grant, journey):
    reference = journey["order"]["reference"]
    result = finance.post(
        REFUNDS_URL,
        {
            "grant_id": grant.pk,
            "reference": reference,
            "amount": "50.00",
            "claim": f"RF-{reference}",
            "reason": "Missing item",
            "evidence": "Returned item receipt",
        },
    )
    assert result.status_code == 200, result.content
    sale, refund = _ledger_order(finance, reference)["entries"]
    assert refund["original_id"] == sale["id"]
    return datetime.fromisoformat(refund["posted_at"])


def test_multiple_restaurants_currency_separation_balances_and_replay_safety(
    settings, seeded, cafe
):
    settings.CATALOG_CURRENCIES = ["ILS", "USD"]
    admin, _, _ = staff_cookie_client("adm-multi@example.test", can_manage=True)
    finance, _, fin_grant = finance_staff_client("fin-multi@example.test")

    _approve_10_pct(finance, fin_grant, seeded, currency="ILS")
    _approve_10_pct(
        finance,
        fin_grant,
        cafe,
        currency="USD",
        delivery_responsibility="fulfillment_mode",
        fee_allocation="driver",
    )
    _approve_10_pct(finance, fin_grant, cafe, currency="ILS")

    customer = make_customer("buyer-multi@example.test")
    seeded_driver = make_driver(seeded, email="drv-seeded@example.test")
    cafe_platform_driver = make_driver(None, email="drv-plat@example.test")
    cafe_merchant_driver = make_driver(cafe, email="drv-cafe@example.test")

    # Restaurant 1 (ILS): delivered cash (verified/eligible) + replay delivery
    ord1 = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=seeded_driver,
        payment_method="cash_on_delivery",
        price="100.00",
        fee="0.00",
    )
    replay = post_json(
        ord1["driver_client"],
        DRIVER_COMPLETE_URL,
        {
            "grant_id": ord1["driver"].grant_id,
            "offer_id": ord1["offer_id"],
            "code": ord1["delivery_code"],
            "cash_collected": "100.00",
        },
    )
    assert replay.status_code == 200, replay.content
    _verify_cash_handover_via_http(ord1["order"]["reference"])

    # Restaurant 1 (ILS): delivered prepaid (unverified/held)
    ord2 = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=seeded_driver,
        payment_method="electronic",
        currency="ILS",
        price="200.00",
        fee="0.00",
    )

    # Restaurant 2 (USD): delivered prepaid platform delivery with driver fee (verified/eligible)
    ord3 = deliver_order_via_http(
        settings,
        cafe,
        customer=customer,
        driver_device=cafe_platform_driver,
        payment_method="electronic",
        mode="platform",
        currency="USD",
        price="100.00",
        fee="5.00",
    )
    _verify_provider_via_http(ord3["order"]["reference"], currency="USD", amount="105.00")

    # Restaurant 2 (ILS): delivered cash (unverified/held)
    deliver_order_via_http(
        settings,
        cafe,
        customer=customer,
        driver_device=cafe_merchant_driver,
        payment_method="cash_on_delivery",
        currency="ILS",
        price="50.00",
        fee="0.00",
    )

    start = _entry_posted_at(finance, ord1["order"]["reference"]) - timedelta(minutes=1)
    end = start + timedelta(hours=1)
    params = {
        "start": start.isoformat(),
        "end": end.isoformat(),
        "format": "json",
    }

    r1 = admin.get(PERFORMANCE_URL, params)
    r2 = admin.get(PERFORMANCE_URL, params)
    assert r1.status_code == 200, r1.content
    assert r1.content == r2.content
    data = r1.json()

    by_key = {(row["restaurant_slug"], row["currency"]): row for row in data["rows"]}
    assert set(by_key) == {
        ("samboro-ramen", "ILS"),
        ("olive-cafe", "ILS"),
        ("olive-cafe", "USD"),
    }

    samboro_ils = by_key[("samboro-ramen", "ILS")]
    assert samboro_ils["delivered_order_count"] == 2
    assert samboro_ils["gross_sales"] == "300.00"
    assert samboro_ils["merchandise_subtotal"] == "300.00"
    assert samboro_ils["delivery_fees"] == "0.00"
    assert samboro_ils["discounts"] == "0.00"
    assert samboro_ils["cash"] == "100.00"
    assert samboro_ils["processor"] == "200.00"
    assert samboro_ils["restaurant_payable"] == "270.00"
    assert samboro_ils["platform_revenue"] == "30.00"
    assert samboro_ils["driver_earnings"] == "0.00"
    assert samboro_ils["commission"] == "30.00"
    assert samboro_ils["paid_out"] == "0.00"
    assert samboro_ils["outstanding_balance"] == "270.00"
    assert samboro_ils["eligible_balance"] == "90.00"
    assert samboro_ils["held_amount"] == "180.00"
    assert samboro_ils["unposted_held_amount"] == "0.00"
    assert samboro_ils["reconciliation"]["sales_delta"] == "0.00"
    assert samboro_ils["reconciliation"]["balance_delta"] == "0.00"
    assert samboro_ils["reconciliation"]["math_balanced"] is True
    assert samboro_ils["reconciliation"]["has_exceptions"] is True
    assert samboro_ils["reconciliation"]["exception_count"] == 1

    cafe_usd = by_key[("olive-cafe", "USD")]
    assert cafe_usd["delivered_order_count"] == 1
    assert cafe_usd["gross_sales"] == "105.00"
    assert cafe_usd["merchandise_subtotal"] == "100.00"
    assert cafe_usd["delivery_fees"] == "5.00"
    assert cafe_usd["cash"] == "0.00"
    assert cafe_usd["processor"] == "105.00"
    assert cafe_usd["restaurant_payable"] == "90.00"
    assert cafe_usd["platform_revenue"] == "10.00"
    assert cafe_usd["driver_earnings"] == "5.00"
    assert cafe_usd["commission"] == "10.00"
    assert cafe_usd["outstanding_balance"] == "90.00"
    assert cafe_usd["eligible_balance"] == "90.00"
    assert cafe_usd["held_amount"] == "0.00"
    assert cafe_usd["reconciliation"]["math_balanced"] is True
    assert cafe_usd["reconciliation"]["has_exceptions"] is False
    assert cafe_usd["reconciliation"]["exception_count"] == 0

    cafe_ils = by_key[("olive-cafe", "ILS")]
    assert cafe_ils["gross_sales"] == "50.00"
    assert cafe_ils["commission"] == "5.00"
    assert cafe_ils["outstanding_balance"] == "45.00"
    assert cafe_ils["eligible_balance"] == "0.00"
    assert cafe_ils["held_amount"] == "45.00"

    totals = data["totals_by_currency"]
    assert set(totals) == {"ILS", "USD"}
    assert totals["ILS"]["gross_sales"] == "350.00"
    assert totals["ILS"]["commission"] == "35.00"
    assert totals["ILS"]["restaurant_payable"] == "315.00"
    assert totals["ILS"]["outstanding_balance"] == "315.00"
    assert totals["ILS"]["eligible_balance"] == "90.00"
    assert totals["ILS"]["held_amount"] == "225.00"
    assert totals["ILS"]["cash"] == "150.00"
    assert totals["ILS"]["processor"] == "200.00"
    assert totals["ILS"]["driver_earnings"] == "0.00"
    assert totals["ILS"]["reconciliation"]["math_balanced"] is True
    assert totals["USD"]["gross_sales"] == "105.00"
    assert totals["USD"]["driver_earnings"] == "5.00"
    assert totals["USD"]["eligible_balance"] == "90.00"
    assert totals["USD"]["held_amount"] == "0.00"
    assert ord2["order"]["id"]

    # Currency filter strictly isolates USD.
    usd_only = admin.get(PERFORMANCE_URL, {**params, "currency": "USD"}).json()
    assert len(usd_only["rows"]) == 1
    assert usd_only["rows"][0]["currency"] == "USD"
    assert set(usd_only["totals_by_currency"]) == {"USD"}


def test_cancellations_failed_deliveries_exceptions_and_late_refund_period(settings, seeded, cafe):
    settings.CATALOG_CURRENCIES = ["ILS", "USD"]
    settings.CASH_ON_DELIVERY_ENABLED = True
    settings.MERCHANT_DRIVERS_ENABLED = True
    admin, _, _ = staff_cookie_client("adm-exc@example.test", can_manage=True)
    finance, _, fin_grant = finance_staff_client("fin-exc@example.test")
    ops, _, ops_grant = staff_cookie_client("ops-exc@example.test", operations=True)

    _approve_10_pct(finance, fin_grant, seeded, currency="ILS")
    customer = make_customer("buyer-exc@example.test")
    customer_client, _, address = customer
    seeded_driver = make_driver(seeded, email="drv-exc@example.test")
    cafe_driver = make_driver(cafe, email="drv-cafe-exc@example.test")

    # 1. A callback for the wrong amount creates a real payment review exception.
    ord_sale = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=seeded_driver,
        payment_method="electronic",
        currency="ILS",
        price="100.00",
        fee="0.00",
    )
    assert _signed_callback(settings, _attempt_id(ord_sale), amount="99.00").status_code == 409

    # 2. Disputed cash sale on seeded (ILS 40.00).
    ord_disputed = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=seeded_driver,
        payment_method="cash_on_delivery",
        currency="ILS",
        price="40.00",
        fee="0.00",
    )
    cashier, _, cashier_grant = staff_cookie_client("cashier-perf@example.test", cashier=True)
    dispute = post_json(
        cashier,
        f"{HANDOVERS_URL}?format=json",
        {
            "grant_id": cashier_grant.pk,
            "action": "open_dispute",
            "order_reference": ord_disputed["order"]["reference"],
            "dispute_reference": "DISPUTE-PERF",
            "amount": "40.00",
            "reason": "Missing remittance",
            "evidence": "Deposit receipt",
        },
    )
    assert dispute.status_code == 201, dispute.content

    # 3. Cancelled order on seeded (ILS 80.00).
    _, item_cancel = setup_delivery_and_item(
        seeded, price="80.00", fee="0.00", mode="merchant", currency="ILS"
    )
    ord_cancel = place_order_http(
        customer_client,
        seeded,
        item_cancel,
        address=address,
        payment_method="cash_on_delivery",
    )
    cancelled = post_json(
        customer_client,
        f"{ORDERS_CANCEL_URL}/{ord_cancel['id']}/cancel",
        {"reason": "Changed mind"},
    )
    assert cancelled.status_code == 200, cancelled.content

    # 4. Failed delivery after pickup on seeded (ILS 30.00).
    ord_failed = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=seeded_driver,
        payment_method="cash_on_delivery",
        currency="ILS",
        price="30.00",
        fee="0.00",
        complete=False,
    )
    reported = post_json(
        ord_failed["driver_client"],
        DRIVER_CASES_URL,
        {
            "grant_id": ord_failed["driver"].grant_id,
            "offer_id": ord_failed["offer_id"],
            "attempt": 1,
            "reason": "unreachable",
            "details": "No answer",
        },
    )
    assert reported.status_code == 200, reported.content
    resolved = ops.post(
        ORDERS_CONSOLE_URL,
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

    # 5. Delivered order without approved terms on cafe (USD 60.00) -> unposted exception.
    ord_unposted = deliver_order_via_http(
        settings,
        cafe,
        customer=customer,
        driver_device=cafe_driver,
        payment_method="cash_on_delivery",
        currency="USD",
        price="60.00",
        fee="0.00",
    )

    t_p1_start = _entry_posted_at(finance, ord_sale["order"]["reference"]) - timedelta(minutes=1)
    # Post a late partial refund strictly after P1 ends.
    t_refund = _refund_half(finance, fin_grant, ord_sale)
    t_p1_end = t_refund

    # Period 1: refund not visible yet; sales, cancellation, failed, unposted, disputed, review visible.
    p1 = admin.get(
        PERFORMANCE_URL,
        {"start": t_p1_start.isoformat(), "end": t_p1_end.isoformat(), "format": "json"},
    )
    assert p1.status_code == 200, p1.content
    p1_data = p1.json()
    p1_by_key = {(row["restaurant_slug"], row["currency"]): row for row in p1_data["rows"]}

    samboro = p1_by_key[("samboro-ramen", "ILS")]
    assert samboro["delivered_order_count"] == 2
    assert samboro["gross_sales"] == "140.00"
    assert samboro["cancellation_count"] == 1
    assert samboro["cancellation_amount"] == "80.00"
    assert samboro["failed_order_count"] == 1
    assert samboro["failed_amount"] == "30.00"
    assert samboro["refunds"] == "0.00"
    assert samboro["commission"] == "14.00"
    assert samboro["restaurant_payable"] == "126.00"
    assert samboro["eligible_balance"] == "0.00"
    assert samboro["held_amount"] == "126.00"
    assert samboro["outstanding_balance"] == "126.00"
    assert samboro["payment_review_count"] == 1
    assert samboro["reconciliation"]["math_balanced"] is True
    assert samboro["reconciliation"]["has_exceptions"] is True

    cafe_row = p1_by_key[("olive-cafe", "USD")]
    assert cafe_row["delivered_order_count"] == 1
    assert cafe_row["posted_sales_count"] == 0
    assert cafe_row["unposted_delivered_count"] == 1
    assert cafe_row["gross_sales"] == "60.00"
    assert cafe_row["unposted_held_amount"] == "60.00"
    assert cafe_row["reconciliation"]["sales_delta"] == "0.00"
    assert cafe_row["reconciliation"]["math_balanced"] is True
    assert cafe_row["reconciliation"]["has_exceptions"] is True

    exc_codes = {(exc["code"], exc["order_id"]) for exc in p1_data["exceptions"]}
    assert ("payment_review", ord_sale["order"]["id"]) in exc_codes
    assert ("held_ledger_entry", ord_disputed["order"]["id"]) in exc_codes
    assert ("failed_delivery", ord_failed["order"]["id"]) in exc_codes
    assert ("unposted_delivered", ord_unposted["order"]["id"]) in exc_codes

    # Period 2: late partial refund reduces period 2 totals without altering period 1.
    p2 = admin.get(
        PERFORMANCE_URL,
        {
            "start": t_refund.isoformat(),
            "end": (t_refund + timedelta(minutes=1)).isoformat(),
            "format": "json",
        },
    )
    assert p2.status_code == 200, p2.content
    p2_data = p2.json()
    assert len(p2_data["rows"]) == 1
    p2_row = p2_data["rows"][0]
    assert p2_row["restaurant_slug"] == "samboro-ramen"
    assert p2_row["currency"] == "ILS"
    assert p2_row["delivered_order_count"] == 0
    assert p2_row["gross_sales"] == "0.00"
    assert p2_row["refunds"] == "-50.00"
    assert p2_row["processor"] == "-50.00"
    assert p2_row["restaurant_payable"] == "-45.00"
    assert p2_row["platform_revenue"] == "-5.00"
    assert p2_row["commission"] == "-5.00"
    assert p2_row["eligible_balance"] == "0.00"
    assert p2_row["held_amount"] == "-45.00"
    assert p2_row["outstanding_balance"] == "-45.00"
    assert p2_row["reconciliation"]["sales_delta"] == "0.00"
    assert p2_row["reconciliation"]["balance_delta"] == "0.00"
    assert p2_row["reconciliation"]["math_balanced"] is True


def test_admin_only_scoped_restaurant_and_order_drilldown(settings, seeded, cafe):
    settings.CATALOG_CURRENCIES = ["ILS", "USD"]
    admin, _, _ = staff_cookie_client("adm-dd@example.test", can_manage=True)
    finance, _, fin_grant = finance_staff_client("fin-dd@example.test")
    owner, _, _ = staff_cookie_client(
        "owner-dd@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    ops, _, _ = staff_cookie_client("ops-dd@example.test", operations=True)

    _approve_10_pct(finance, fin_grant, seeded, currency="ILS")
    _approve_10_pct(finance, fin_grant, cafe, currency="USD")
    buyer_email = "private-buyer-dd@example.test"
    customer = make_customer(buyer_email)
    seeded_driver = make_driver(seeded, email="drv-dd-s@example.test")
    cafe_driver = make_driver(cafe, email="drv-dd-c@example.test")

    ord_s = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=seeded_driver,
        payment_method="electronic",
        currency="ILS",
        price="100.00",
        fee="0.00",
    )
    assert _signed_callback(settings, _attempt_id(ord_s), amount="99.00").status_code == 409

    ord_c = deliver_order_via_http(
        settings,
        cafe,
        customer=customer,
        driver_device=cafe_driver,
        payment_method="cash_on_delivery",
        currency="USD",
        price="75.00",
        fee="0.00",
    )

    t_p1_start = _entry_posted_at(finance, ord_s["order"]["reference"]) - timedelta(minutes=1)
    t_refund = _refund_half(finance, fin_grant, ord_s)

    # Non-admins denied drill-downs even for their own restaurant or finance role.
    for client in (owner, finance, ops):
        assert (
            client.get(
                PERFORMANCE_URL,
                {"restaurant_id": str(seeded.pk), "format": "json"},
            ).status_code
            == 403
        )
        assert (
            client.get(
                PERFORMANCE_URL,
                {"order_id": ord_s["order"]["id"], "format": "json"},
            ).status_code
            == 403
        )

    # Restaurant drill-down isolates seeded from cafe.
    rest_resp = admin.get(
        PERFORMANCE_URL,
        {
            "start": t_p1_start.isoformat(),
            "end": t_refund.isoformat(),
            "restaurant_id": str(seeded.pk),
            "format": "json",
        },
    )
    assert rest_resp.status_code == 200, rest_resp.content
    rest_data = rest_resp.json()
    assert [row["restaurant_slug"] for row in rest_data["rows"]] == ["samboro-ramen"]
    assert set(rest_data["totals_by_currency"]) == {"ILS"}
    assert all(exc["restaurant_slug"] == "samboro-ramen" for exc in rest_data["exceptions"])
    detail = rest_data["restaurant_detail"]
    assert detail["restaurant"]["slug"] == "samboro-ramen"
    assert [item["order_id"] for item in detail["orders"]] == [ord_s["order"]["id"]]
    assert f"order_id={ord_s['order']['id']}" in detail["orders"][0]["drilldown_url"]

    # Order drill-down from Period 2 shows in-period refund + out-of-period sale, without PII.
    ord_resp = admin.get(
        PERFORMANCE_URL,
        {
            "start": t_refund.isoformat(),
            "end": (t_refund + timedelta(minutes=1)).isoformat(),
            "restaurant_id": str(seeded.pk),
            "order_id": ord_s["order"]["id"],
            "format": "json",
        },
    )
    assert ord_resp.status_code == 200, ord_resp.content
    body = ord_resp.content.decode()
    assert buyer_email not in body
    assert ord_s["order"]["payment_url"] not in body
    od = ord_resp.json()["order_detail"]
    assert od["order"]["reference"] == ord_s["order"]["reference"]
    assert od["order"]["terms_snapshot"]["commission_rate_percent"] == "10.0000"
    assert len(od["order_events"]) >= 1
    assert len(od["payment_attempts"]) == 1
    assert any(ev["needs_review"] is True for ev in od["payment_events"])
    assert len(od["ledger_entries"]) == 2
    by_kind = {entry["kind"]: entry for entry in od["ledger_entries"]}
    assert by_kind["sale"]["in_period"] is False
    assert by_kind["refund"]["in_period"] is True
    assert od["ledger_totals"]["in_period"]["restaurant"] == "-45.00"
    assert od["ledger_totals"]["in_period"]["commission"] == "-5.00"
    assert od["ledger_totals"]["all_time"]["restaurant"] == "45.00"
    assert od["ledger_totals"]["all_time"]["commission"] == "5.00"
    assert "payment_review" in od["exceptions"]

    # Lookup by reference matches order_id lookup.
    ref_resp = admin.get(
        PERFORMANCE_URL,
        {
            "start": t_refund.isoformat(),
            "end": (t_refund + timedelta(minutes=1)).isoformat(),
            "reference": ord_s["order"]["reference"].lower(),
            "format": "json",
        },
    )
    assert ref_resp.status_code == 200, ref_resp.content
    assert ref_resp.json()["order_detail"]["order"]["order_id"] == ord_s["order"]["id"]

    # Cross-restaurant scope mismatches and unknown identifiers return 404.
    for bad_params in (
        {"restaurant_id": "00000000-0000-0000-0000-000000000001"},
        {"order_id": "00000000-0000-0000-0000-000000000001"},
        {"reference": "BB-00000000"},
        {"restaurant_id": str(cafe.pk), "order_id": ord_s["order"]["id"]},
        {"restaurant_id": str(cafe.pk), "reference": ord_s["order"]["reference"]},
        {"order_id": ord_s["order"]["id"], "reference": ord_c["order"]["reference"]},
        {"currency": "USD", "order_id": ord_s["order"]["id"]},
    ):
        resp = admin.get(PERFORMANCE_URL, {**bad_params, "format": "json"})
        assert resp.status_code == 404, (bad_params, resp.status_code, resp.content)


def test_bilingual_html_console_drilldown_and_security_headers(settings, seeded, cafe):
    settings.CATALOG_CURRENCIES = ["ILS", "USD"]
    admin_en, _, _ = staff_cookie_client("adm-en@example.test", language="en", can_manage=True)
    admin_ar, _, _ = staff_cookie_client("adm-ar@example.test", language="ar", can_manage=True)
    finance, _, fin_grant = finance_staff_client("fin-html@example.test")

    _approve_10_pct(finance, fin_grant, seeded, currency="ILS")
    buyer_email = "private-html-buyer@example.test"
    customer = make_customer(buyer_email)
    seeded_driver = make_driver(seeded, email="drv-html-s@example.test")
    cafe_driver = make_driver(cafe, email="drv-html-c@example.test")

    ord_s = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=seeded_driver,
        payment_method="electronic",
        currency="ILS",
        price="100.00",
        fee="0.00",
    )
    deliver_order_via_http(
        settings,
        cafe,
        customer=customer,
        driver_device=cafe_driver,
        payment_method="cash_on_delivery",
        currency="USD",
        price="50.00",
        fee="0.00",
    )
    start = _entry_posted_at(finance, ord_s["order"]["reference"]) - timedelta(minutes=1)
    end = start + timedelta(hours=1)
    params = {"start": start.isoformat(), "end": end.isoformat()}

    html_en = admin_en.get(PERFORMANCE_URL, params)
    assert html_en.status_code == 200, html_en.content
    assert "no-store" in html_en["Cache-Control"]
    assert "default-src 'none'" in html_en["Content-Security-Policy"]
    assert html_en["X-Frame-Options"] == "DENY"
    assert html_en["Referrer-Policy"] == "same-origin"
    body_en = html_en.content.decode()
    assert 'lang="en" dir="ltr"' in body_en
    assert "Restaurant performance" in body_en
    assert "Samboro Ramen" in body_en
    assert "Olive Cafe" in body_en
    assert "ILS" in body_en and "USD" in body_en
    assert "format=json" in body_en
    assert f"restaurant_id={seeded.pk}" in body_en
    assert buyer_email not in body_en

    html_ar = admin_ar.get(PERFORMANCE_URL, params)
    assert html_ar.status_code == 200, html_ar.content
    body_ar = html_ar.content.decode()
    assert 'lang="ar" dir="rtl"' in body_ar
    assert "أداء المطاعم" in body_ar
    assert "مقهى الزيتون" in body_ar

    order_html = admin_en.get(
        PERFORMANCE_URL,
        {**params, "restaurant_id": str(seeded.pk), "order_id": ord_s["order"]["id"]},
    )
    assert order_html.status_code == 200, order_html.content
    order_body = order_html.content.decode()
    assert ord_s["order"]["reference"] in order_body
    assert buyer_email not in order_body
    assert ord_s["order"]["payment_url"] not in order_body
    assert "Order timeline" in order_body
    assert "Ledger entries" in order_body
