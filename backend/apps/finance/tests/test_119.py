"""Focused #119 tests: promotion funding, support visibility, and affected-line refunds."""

import json
from decimal import Decimal
from uuid import uuid4

import pytest
from django.utils import timezone

from apps.accounts.models import User
from apps.catalog.tests import conftest
from apps.delivery.models import Driver
from apps.finance.ledger import record_delivery
from apps.finance.terms import snapshot_order_terms
from apps.finance.tests.fixtures import (
    TERMS_ORDERS_URL,
    approve_terms_via_http,
    finance_staff_client,
    post_json,
    staff_cookie_client,
)
from apps.finance.tests.journeys import (
    LEDGER_CONSOLE_URL,
    deliver_order_via_http,
    enable_payment_simulator,
    use_fast_hasher,
)
from apps.orders.models import DeliveryProof, Order, PaymentAttempt, Trip, TripOffer
from apps.promotions.eligibility import promotions_enabled
from apps.promotions.tests.support import offer, post_offer, reviewer_client, workspace_client

seeded = conftest.seeded

STATEMENTS_URL = "/api/v1/workspace/statements"
PROMO_ORDERS_URL = "/api/v1/staff/console/promotions/orders"
REFUNDS_URL = "/api/v1/staff/refunds/issue"
CASH_URL = "/api/v1/staff/cash-reimbursements/actions"


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize(
    "percent,net,platform", [(100, "45.00", "0.00"), (0, "40.00", "5.00"), (40, "42.00", "3.00")]
)
def test_reviewed_campaign_through_delivery_edit_and_partial_refund(
    settings, seeded, percent, net, platform
):
    use_fast_hasher(settings)
    settings.PROMOTIONS_ENABLED = True
    owner, _, grant = workspace_client(restaurant=seeded)
    reviewer, _, operations = reviewer_client()
    finance, _, staff = finance_staff_client("funding@example.test")
    approve_terms_via_http(finance, staff, seeded)
    terms = offer(
        platform_funding_percent=str(percent), restaurant_funding_percent=str(100 - percent)
    )
    draft = post_offer(owner, grant, terms).json()
    campaign_id = draft["id"]

    def approve(revision):
        submitted = post_offer(
            owner, grant, {}, action="submit", campaign_id=campaign_id, revision=revision
        )
        assert submitted.status_code == 200
        approved = post_json(
            reviewer,
            "/api/v1/staff/promotions",
            {
                "action": "approve",
                "grant_id": operations.pk,
                "campaign_id": campaign_id,
                "revision": submitted.json()["revision"],
                "reason": "Terms checked",
            },
        )
        assert approved.status_code == 200

    approve(draft["revision"])
    receipt = deliver_order_via_http(
        settings, seeded, coupon_code="WELCOME10", payment_method="electronic"
    )["receipt"]
    assert receipt["promotion_code"] == "WELCOME10"
    assert receipt["total"] == "90.00"
    current = owner.get("/api/v1/workspace/promotions", {"grant_id": grant.pk}).json()["campaigns"][
        0
    ]
    edit = post_offer(
        owner,
        grant,
        offer(benefit_value="20.00"),
        action="save",
        campaign_id=campaign_id,
        revision=current["revision"],
    )
    approve(edit.json()["revision"])
    response = post_json(
        finance,
        REFUNDS_URL,
        {
            "grant_id": staff.pk,
            "reference": receipt["reference"],
            "claim": "half",
            "amount": "45.00",
            "reason": "Partial return",
            "evidence": "support",
            "line_allocations": '[{"index":0,"amount":"45.00"}]',
        },
    )
    assert response.status_code == 200
    stmt = owner.get(
        STATEMENTS_URL, {"grant_id": grant.pk, "order_id": receipt["id"], "format": "json"}
    ).json()
    assert stmt["totals"]["net_total"] == net
    assert stmt["totals"]["platform"] == platform
    ledger = finance.get(
        LEDGER_CONSOLE_URL, {"reference": receipt["reference"], "format": "json"}
    ).json()
    assert ledger["totals_by_currency"]["ILS"]["processor"] == "45.00"
    report = owner.get("/api/v1/workspace/promotions/usage", {"grant_id": grant.pk}).json()[
        "campaigns"
    ][0]
    assert report["consumed_count"] == 1
    assert report["consumed_amount"] == "10.00"


def _make_delivered_order(
    restaurant,
    *,
    lines,
    promotion,
    fee="5.00",
    payment_method="electronic",
    commission_basis="net_merchandise",
    fee_allocation="driver",
    delivery_responsibility="platform",
    discount_funding="restaurant",
    discount_platform_share_percent="0.0000",
    commission_rate_percent="10.0000",
    finance_client=None,
    finance_grant=None,
    customer=None,
    driver=None,
):
    if customer is None:
        customer = User.objects.create_user(
            email=f"cust-{uuid4().hex[:8]}@example.test",
            password="pw",
            is_verified=True,
        )
        customer.grants.create(role="customer")
    if driver is None:
        driver_user = User.objects.create_user(
            email=f"drv-{uuid4().hex[:8]}@example.test",
            password="pw",
            is_verified=True,
        )
        driver_grant = driver_user.grants.create(role="driver")
        driver = Driver.objects.create(grant=driver_grant)
    else:
        driver_user = driver.grant.user

    if finance_client is not None and finance_grant is not None:
        approve_terms_via_http(
            finance_client,
            finance_grant,
            restaurant,
            currency="ILS",
            commission_basis=commission_basis,
            commission_rate_percent=commission_rate_percent,
            delivery_responsibility=delivery_responsibility,
            fee_allocation=fee_allocation,
            discount_funding=discount_funding,
            discount_platform_share_percent=discount_platform_share_percent,
        )
    now = timezone.now()

    subtotal = sum((Decimal(line["amount"]) for line in lines), Decimal("0.00"))
    discount = Decimal(promotion["discount"]) if promotion else Decimal("0.00")
    fee_dec = Decimal(fee)
    total = subtotal + fee_dec - discount

    order = Order.objects.create(
        customer=customer,
        restaurant=restaurant,
        submission_key=f"sub-{uuid4().hex[:10]}",
        request_fingerprint=uuid4().hex,
        quote_digest=uuid4().hex,
        payment_method=payment_method,
        order_status="delivered",
        delivery_status="delivered",
        payment_status="paid",
        restaurant_name={"en": restaurant.name_en, "ar": restaurant.name_ar},
        restaurant_slug=restaurant.slug,
        lines=lines,
        promotion=promotion,
        destination={"label": "Home"},
        fulfillment_mode="platform",
        subtotal=subtotal,
        fee=fee_dec,
        discount=discount,
        total=total,
        minimum_subtotal=Decimal("0.00"),
        currency="ILS",
    )
    snapshot_order_terms(order, at=now)

    trip = Trip.objects.create(order=order, status=Trip.Status.DELIVERED)
    offer = TripOffer.objects.create(
        trip=trip,
        driver=driver,
        grant_revision=1,
        offered_by=driver_user,
        status=TripOffer.Status.COMPLETED,
        expires_at=now + timezone.timedelta(minutes=15),
    )
    proof = DeliveryProof.objects.create(
        trip=trip,
        offer=offer,
        code_digest="a" * 64,
        cash_collected=total if payment_method == "cash_on_delivery" else None,
        currency="ILS",
    )
    if payment_method != "cash_on_delivery":
        PaymentAttempt.objects.create(
            order=order,
            method=payment_method,
            amount=total,
            currency="ILS",
            status="paid",
            provider_status="paid",
            masked_reference="****4242",
            expires_at=now + timezone.timedelta(minutes=15),
        )
    record_delivery(order, proof=proof, driver=driver, actor=driver_user, posted_at=now)
    return order, proof


def _two_line_split_promo(
    restaurant_id, *, platform_percent="50.00", disc_plat="5.00", disc_rest="5.00"
):
    if disc_plat == "10.00":
        p0, p1, r0, r1 = "3.34", "6.66", "0.00", "0.00"
    elif disc_plat == "0.00":
        p0, p1, r0, r1 = "0.00", "0.00", "3.34", "6.66"
    else:
        p0, p1, r0, r1 = "1.67", "3.33", "1.67", "3.33"
    lines = [
        {
            "restaurant_id": str(restaurant_id),
            "item_id": str(uuid4()),
            "quantity": 1,
            "amount": "10.00",
        },
        {
            "restaurant_id": str(restaurant_id),
            "item_id": str(uuid4()),
            "quantity": 2,
            "amount": "20.00",
        },
    ]
    promotion = {
        "campaign_id": str(uuid4()),
        "version_id": str(uuid4()),
        "code": "PROMO10",
        "platform_percent": platform_percent,
        "discount": "10.00",
        "allocations": [
            {"discount": "3.34", "platform": p0, "restaurant": r0},
            {"discount": "6.66", "platform": p1, "restaurant": r1},
        ],
    }
    return lines, promotion


@pytest.mark.django_db
@pytest.mark.parametrize(
    (
        "platform_percent",
        "disc_plat",
        "disc_rest",
        "expected_funding",
        "exp_comm",
        "exp_rest",
        "exp_plat",
    ),
    [
        ("100.00", "10.00", "0.00", "platform", "3.00", "27.00", "-7.00"),
        ("0.00", "0.00", "10.00", "restaurant", "2.00", "18.00", "2.00"),
        ("50.00", "5.00", "5.00", "shared", "2.50", "22.50", "-2.50"),
    ],
)
def test_frozen_promotion_funding_in_ledger_and_statement(
    settings,
    seeded,
    platform_percent,
    disc_plat,
    disc_rest,
    expected_funding,
    exp_comm,
    exp_rest,
    exp_plat,
):
    use_fast_hasher(settings)
    enable_payment_simulator(settings)
    assert promotions_enabled() is False

    finance, _, f_grant = finance_staff_client(f"fin-{uuid4().hex[:6]}@example.test")
    owner, _, o_grant = staff_cookie_client(
        f"own-{uuid4().hex[:6]}@example.test",
        role="restaurant",
        restaurant=seeded,
        member_role="owner",
    )

    lines, promotion = _two_line_split_promo(
        seeded.pk,
        platform_percent=platform_percent,
        disc_plat=disc_plat,
        disc_rest=disc_rest,
    )
    order, _ = _make_delivered_order(
        seeded,
        lines=lines,
        promotion=promotion,
        fee="5.00",
        commission_basis="net_merchandise",
        discount_funding="restaurant",
        discount_platform_share_percent="0.0000",
        finance_client=finance,
        finance_grant=f_grant,
    )

    order.terms_snapshot.refresh_from_db()
    assert order.terms_snapshot.discount_funding == expected_funding
    assert order.terms_snapshot.discount_platform_amount == Decimal(disc_plat)
    assert order.terms_snapshot.discount_restaurant_amount == Decimal(disc_rest)
    assert order.terms_snapshot.platform_commission == Decimal(exp_comm)
    assert order.terms_snapshot.restaurant_net_amount == Decimal(exp_rest)
    assert order.terms_snapshot.platform_net_amount == Decimal(exp_plat)

    ledger = finance.get(
        LEDGER_CONSOLE_URL, {"reference": order.reference, "format": "json"}
    ).json()
    assert len(ledger["entries"]) == 1
    entry = ledger["entries"][0]
    assert entry["processor"] == "25.00"
    assert entry["restaurant"] == exp_rest
    assert entry["platform"] == exp_plat
    assert entry["driver_amount"] == "5.00"
    assert entry["commission"] == exp_comm

    stmt = owner.get(
        STATEMENTS_URL,
        {"grant_id": o_grant.pk, "order_id": str(order.pk), "format": "json"},
    )
    assert stmt.status_code == 200, stmt.content
    body = stmt.json()
    assert body["order"]["promotion_code"] == "PROMO10"
    assert body["totals"]["discount_platform"] == disc_plat
    assert body["totals"]["discount_restaurant"] == disc_rest
    assert body["totals"]["net_total"] == exp_rest
    assert body["totals"]["platform"] == exp_plat
    assert body["totals"]["driver_amount"] == "5.00"


@pytest.mark.django_db
def test_support_and_finance_can_read_promotion_allocations(settings, seeded):
    use_fast_hasher(settings)
    enable_payment_simulator(settings)

    finance, _, f_grant = finance_staff_client(f"fin-sup-{uuid4().hex[:6]}@example.test")
    support, _, _ = staff_cookie_client(
        f"sup-{uuid4().hex[:6]}@example.test", role="platform", support=True
    )
    ops, _, _ = staff_cookie_client(
        f"ops-{uuid4().hex[:6]}@example.test", role="platform", operations=True
    )
    owner, _, _ = staff_cookie_client(
        f"own-{uuid4().hex[:6]}@example.test",
        role="restaurant",
        restaurant=seeded,
        member_role="owner",
    )

    lines, promotion = _two_line_split_promo(seeded.pk)
    order, _ = _make_delivered_order(
        seeded,
        lines=lines,
        promotion=promotion,
        fee="5.00",
        commission_basis="merchandise_subtotal",
        finance_client=finance,
        finance_grant=f_grant,
    )

    # Support remains blocked from finance terms endpoint, allowed on promotions/orders.
    assert support.get(TERMS_ORDERS_URL, {"reference": order.reference}).status_code == 403
    for denied_client in (ops, owner):
        assert (
            denied_client.get(PROMO_ORDERS_URL, {"reference": order.reference}).status_code == 403
        )

    for allowed_client in (support, finance):
        resp = allowed_client.get(PROMO_ORDERS_URL, {"reference": order.reference})
        assert resp.status_code == 200, resp.content
        data = resp.json()
        assert data["reference"] == order.reference
        assert data["promotion_code"] == "PROMO10"
        assert data["promotion"] == promotion
        assert data["discount_funding"] == "shared"
        assert data["discount_platform_amount"] == "5.00"
        assert data["discount_restaurant_amount"] == "5.00"
        assert len(data["lines"]) == 2
        assert data["lines"][0]["allocation"] == {
            "discount": "3.34",
            "platform": "1.67",
            "restaurant": "1.67",
        }

    # Finance terms/orders also exposes the frozen promotion dict.
    terms_resp = finance.get(TERMS_ORDERS_URL, {"reference": order.reference})
    assert terms_resp.status_code == 200
    assert terms_resp.json()["orders"][0]["promotion"] == promotion


@pytest.mark.django_db
def test_affected_line_partial_refund_electronic_reverses_exact_shares_and_is_idempotent(
    settings, seeded
):
    use_fast_hasher(settings)
    enable_payment_simulator(settings)

    finance, _, f_grant = finance_staff_client(f"fin-ref-{uuid4().hex[:6]}@example.test")
    owner, _, o_grant = staff_cookie_client(
        f"own-ref-{uuid4().hex[:6]}@example.test",
        role="restaurant",
        restaurant=seeded,
        member_role="owner",
    )

    lines, promotion = _two_line_split_promo(seeded.pk)
    order, _ = _make_delivered_order(
        seeded,
        lines=lines,
        promotion=promotion,
        fee="5.00",
        commission_basis="merchandise_subtotal",
        finance_client=finance,
        finance_grant=f_grant,
    )
    # Line 0: gross 10.00, disc 3.34 (plat 1.67, rest 1.67), comm 1.00 => paid 6.66, plat -0.67, rest 7.33
    # Line 1: gross 20.00, disc 6.66 (plat 3.33, rest 3.33), comm 2.00 => paid 13.34, plat -1.33, rest 14.67
    # Fee: driver 5.00
    # Sale: processor 25.00, rest 22.00, plat -2.00, driver 5.00, comm 3.00

    # Refund line 0 only (net paid 6.66)
    payload_0 = {
        "grant_id": f_grant.pk,
        "reference": order.reference,
        "claim": "LINE-0",
        "amount": "6.66",
        "reason": "Missing item 0",
        "evidence": "Ticket-0",
        "line_allocations": json.dumps([{"index": 0, "amount": "6.66"}]),
    }
    resp = post_json(finance, REFUNDS_URL, payload_0)
    assert resp.status_code == 200, resp.content
    # Idempotent retry does not duplicate ledger entry.
    resp_dup = post_json(finance, REFUNDS_URL, payload_0)
    assert resp_dup.status_code == 200, resp_dup.content

    ledger = finance.get(
        LEDGER_CONSOLE_URL, {"reference": order.reference, "format": "json"}
    ).json()
    assert [e["kind"] for e in ledger["entries"]] == ["sale", "refund"]
    ref0 = ledger["entries"][1]
    assert ref0["processor"] == "-6.66"
    assert ref0["restaurant"] == "-7.33"
    assert ref0["platform"] == "0.67"
    assert ref0["driver_amount"] == "0.00"
    assert ref0["commission"] == "-1.00"

    totals = ledger["totals_by_currency"]["ILS"]
    assert totals["processor"] == "18.34"
    assert totals["restaurant"] == "14.67"
    assert totals["platform"] == "-1.33"
    assert totals["driver_amount"] == "5.00"

    # Refund line 1 (net paid 13.34)
    resp1 = post_json(
        finance,
        REFUNDS_URL,
        {
            "grant_id": f_grant.pk,
            "reference": order.reference,
            "claim": "LINE-1",
            "amount": "13.34",
            "reason": "Missing item 1",
            "evidence": "Ticket-1",
            "line_allocations": json.dumps([{"index": 1, "amount": "13.34"}]),
        },
    )
    assert resp1.status_code == 200, resp1.content

    ledger2 = finance.get(
        LEDGER_CONSOLE_URL, {"reference": order.reference, "format": "json"}
    ).json()
    assert len(ledger2["entries"]) == 3
    ref1 = ledger2["entries"][2]
    assert ref1["processor"] == "-13.34"
    assert ref1["restaurant"] == "-14.67"
    assert ref1["platform"] == "1.33"
    assert ref1["driver_amount"] == "0.00"
    assert ref1["commission"] == "-2.00"

    totals2 = ledger2["totals_by_currency"]["ILS"]
    assert totals2["processor"] == "5.00"
    assert totals2["restaurant"] == "0.00"
    assert totals2["platform"] == "0.00"
    assert totals2["driver_amount"] == "5.00"

    stmt = owner.get(
        STATEMENTS_URL,
        {"grant_id": o_grant.pk, "order_id": str(order.pk), "format": "json"},
    ).json()
    assert stmt["totals"]["net_total"] == "0.00"
    assert stmt["totals"]["platform"] == "0.00"
    assert stmt["totals"]["driver_amount"] == "5.00"
    assert stmt["totals"]["refunds"] == "-22.00"

    # Promotions support endpoint shows recorded refund allocations.
    promo_info = finance.get(PROMO_ORDERS_URL, {"reference": order.reference}).json()
    assert len(promo_info["refund_allocations"]) == 2


@pytest.mark.django_db
def test_affected_line_partial_refund_cash_reverses_exact_shares(settings, seeded):
    use_fast_hasher(settings)
    enable_payment_simulator(settings)

    finance, _, f_grant = finance_staff_client(f"fin-cash-{uuid4().hex[:6]}@example.test")
    lines, promotion = _two_line_split_promo(seeded.pk)
    order, _ = _make_delivered_order(
        seeded,
        lines=lines,
        promotion=promotion,
        fee="5.00",
        payment_method="cash_on_delivery",
        commission_basis="merchandise_subtotal",
        finance_client=finance,
        finance_grant=f_grant,
    )

    approved = post_json(
        finance,
        CASH_URL,
        {
            "grant_id": f_grant.pk,
            "action": "approve",
            "reference": order.reference,
            "claim": "CASH-L0",
            "amount": "6.66",
            "reason": "Missing item 0",
            "evidence": "Receipt-0",
            "line_allocations": json.dumps([{"index": 0, "amount": "6.66"}]),
        },
    )
    assert approved.status_code == 200, approved.content

    completed = post_json(
        finance,
        CASH_URL,
        {
            "grant_id": f_grant.pk,
            "action": "complete",
            "claim": "CASH-L0",
            "revision": 1,
            "evidence": "Paid-0",
        },
    )
    assert completed.status_code == 200, completed.content

    ledger = finance.get(
        LEDGER_CONSOLE_URL, {"reference": order.reference, "format": "json"}
    ).json()
    ref0 = ledger["entries"][1]
    assert ref0["cash"] == "-6.66"
    assert ref0["restaurant"] == "-7.33"
    assert ref0["platform"] == "0.67"
    assert ref0["driver_amount"] == "0.00"
    assert ref0["commission"] == "-1.00"


@pytest.mark.django_db
def test_platform_fee_refund_and_replay_keep_exact_line_shares(settings, seeded):
    use_fast_hasher(settings)
    enable_payment_simulator(settings)
    finance, _, grant = finance_staff_client("fee@example.test")
    lines, promo = _two_line_split_promo(seeded.pk)
    order, _ = _make_delivered_order(
        seeded,
        lines=lines,
        promotion=promo,
        fee_allocation="platform",
        finance_client=finance,
        finance_grant=grant,
    )
    payload = {
        "grant_id": grant.pk,
        "reference": order.reference,
        "claim": "FEE-1",
        "amount": "2.00",
        "reason": "Late delivery",
        "evidence": "Ticket",
    }
    assert post_json(finance, REFUNDS_URL, payload).status_code == 400
    for value in ("2", "2.00"):
        payload["line_allocations"] = '[{"index":"fee","amount":"' + value + '"}]'
        assert post_json(finance, REFUNDS_URL, payload).status_code == 200
    ledger = finance.get(
        LEDGER_CONSOLE_URL, {"reference": order.reference, "format": "json"}
    ).json()
    assert len(ledger["entries"]) == 2
    assert ledger["entries"][1]["platform"] == "-2.00"
    assert Decimal(ledger["entries"][1]["restaurant"]) == 0


@pytest.mark.django_db
def test_invalid_line_allocations_rejected(settings, seeded):
    use_fast_hasher(settings)
    enable_payment_simulator(settings)

    finance, _, f_grant = finance_staff_client(f"fin-inv-{uuid4().hex[:6]}@example.test")
    lines, promotion = _two_line_split_promo(seeded.pk)
    order, _ = _make_delivered_order(
        seeded,
        lines=lines,
        promotion=promotion,
        fee="5.00",
        commission_basis="merchandise_subtotal",
        finance_client=finance,
        finance_grant=f_grant,
    )

    bad_cases = [
        ("BAD-DUP", "6.66", [{"index": 0, "amount": "3.33"}, {"index": 0, "amount": "3.33"}]),
        ("BAD-IDX", "6.66", [{"index": 5, "amount": "6.66"}]),
        ("BAD-SUM", "6.66", [{"index": 0, "amount": "5.00"}]),
        ("BAD-CAP", "7.00", [{"index": 0, "amount": "7.00"}]),
    ]
    for claim, amount, allocs in bad_cases:
        resp = post_json(
            finance,
            REFUNDS_URL,
            {
                "grant_id": f_grant.pk,
                "reference": order.reference,
                "claim": claim,
                "amount": amount,
                "reason": "Test invalid",
                "evidence": "Evd",
                "line_allocations": json.dumps(allocs),
            },
        )
        assert resp.status_code in (400, 409), (claim, resp.status_code)
