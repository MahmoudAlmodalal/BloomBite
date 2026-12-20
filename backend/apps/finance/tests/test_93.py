from datetime import UTC

import pytest
from django.test import Client

from apps.catalog.tests import conftest as catalog_conftest
from apps.finance.tests.fixtures import (
    TERMS_APPROVE_URL,
    TERMS_CONSOLE_URL,
    TERMS_CREATE_URL,
    TERMS_LIST_URL,
    TERMS_ORDERS_URL,
    TERMS_SETTLEMENT_CHECK_URL,
    TERMS_SIGN_OFF_URL,
    TERMS_UPDATE_URL,
    finance_staff_client,
    post_json,
    staff_cookie_client,
)

pytestmark = pytest.mark.django_db
seeded = catalog_conftest.seeded


def test_only_mfa_finance_cookie_staff_can_access_terms_endpoints(seeded):
    anon = Client()
    for url in (
        TERMS_CONSOLE_URL,
        TERMS_LIST_URL,
        TERMS_ORDERS_URL,
        TERMS_SETTLEMENT_CHECK_URL,
    ):
        assert anon.get(url).status_code == 401
    for url in (TERMS_CREATE_URL, TERMS_UPDATE_URL, TERMS_SIGN_OFF_URL, TERMS_APPROVE_URL):
        assert post_json(anon, url, {}).status_code == 401

    customer, _, customer_grant = staff_cookie_client("cust@example.test", role="customer")
    owner, _, owner_grant = staff_cookie_client(
        "owner@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    ops, _, ops_grant = staff_cookie_client("ops@example.test", operations=True)
    support, _, support_grant = staff_cookie_client("support@example.test", support=True)
    admin, _, admin_grant = staff_cookie_client("admin@example.test", can_manage=True)
    no_mfa, _, no_mfa_grant = finance_staff_client("nomfa@example.test", mfa=False)
    native, _, native_grant, native_headers = staff_cookie_client(
        "native-fin@example.test", finance=True, native=True
    )

    for client, grant in (
        (customer, customer_grant),
        (owner, owner_grant),
        (ops, ops_grant),
        (support, support_grant),
        (admin, admin_grant),
        (no_mfa, no_mfa_grant),
    ):
        assert client.get(TERMS_CONSOLE_URL).status_code == 403
        assert client.get(TERMS_LIST_URL).status_code == 403
        assert client.get(TERMS_ORDERS_URL).status_code == 403
        assert client.get(TERMS_SETTLEMENT_CHECK_URL).status_code == 403
        assert post_json(client, TERMS_CREATE_URL, {"grant_id": grant.pk}).status_code == 403
        assert post_json(client, TERMS_UPDATE_URL, {"grant_id": grant.pk}).status_code == 403
        assert post_json(client, TERMS_SIGN_OFF_URL, {"grant_id": grant.pk}).status_code == 403
        assert post_json(client, TERMS_APPROVE_URL, {"grant_id": grant.pk}).status_code == 403

    assert native.get(TERMS_LIST_URL, **native_headers).status_code == 403
    assert (
        native.post(
            TERMS_CREATE_URL,
            {"grant_id": native_grant.pk},
            content_type="application/json",
            **native_headers,
        ).status_code
        == 403
    )

    finance, _, grant = finance_staff_client()
    assert finance.get(TERMS_LIST_URL).status_code == 200
    assert finance.get(TERMS_LIST_URL).json()["terms"] == []
    assert post_json(finance, TERMS_CREATE_URL, {"grant_id": grant.pk + 1}).status_code == 403


def test_draft_requires_valid_policy_and_payout_evidence_signoff_before_activation(seeded):
    from datetime import timedelta

    from django.utils import timezone

    from apps.finance.tests.fixtures import create_terms_draft_via_http

    finance, user, grant = finance_staff_client()
    future_start = (timezone.now() + timedelta(hours=1)).isoformat()

    # Reject invalid numeric types, excess precision, mismatched discount share, naive date
    for overrides in (
        {"commission_rate_percent": 10.5},
        {"commission_rate_percent": True},
        {"commission_rate_percent": "10.12345"},
        {"commission_rate_percent": "100.01"},
        {"commission_rate_percent": "-1.00"},
        {"currency": "EUR"},
        {"commission_basis": "unknown"},
        {"delivery_responsibility": "drone"},
        {"fee_allocation": "tip"},
        {"discount_funding": "restaurant", "discount_platform_share_percent": "10.00"},
        {"discount_funding": "platform", "discount_platform_share_percent": "50.00"},
        {"discount_funding": "shared", "discount_platform_share_percent": "0.00"},
        {"discount_funding": "shared", "discount_platform_share_percent": "100.00"},
        {"rounding_policy": "CEIL"},
        {"effective_from": "2027-01-01T10:00"},
        {"effective_from": None, "effective_immediately": False},
        {
            "effective_from": (timezone.now() + timedelta(hours=2)).isoformat(),
            "effective_to": (timezone.now() + timedelta(hours=1)).isoformat(),
        },
    ):
        resp = create_terms_draft_via_http(
            finance,
            grant,
            seeded,
            **({"effective_from": future_start} | overrides),
        )
        assert resp.status_code == 400, (overrides, resp.status_code, resp.content)

    # Create valid draft without payout evidence sign-off
    created = create_terms_draft_via_http(
        finance,
        grant,
        seeded,
        commission_basis="merchandise_subtotal",
        commission_rate_percent="10.00",
        delivery_responsibility="merchant",
        fee_allocation="delivery_owner",
        discount_funding="shared",
        discount_platform_share_percent="40.00",
        rounding_policy="HALF_UP",
        effective_from=future_start,
        payout_evidence_ref="EVD-101",
    )
    assert created.status_code == 201, created.content
    draft = created.json()["terms"]
    assert draft["status"] == "draft"
    assert draft["revision"] == 1
    assert draft["commission_rate_percent"] == "10.0000"
    assert draft["discount_platform_share_percent"] == "40.0000"
    assert draft["payout_evidence_signed_off_at"] is None

    # Cannot approve before finance sign-off on payout evidence
    blocked = post_json(
        finance,
        TERMS_APPROVE_URL,
        {
            "grant_id": grant.pk,
            "terms_id": draft["id"],
            "revision": draft["revision"],
            "reason": "Try early activation",
        },
    )
    assert blocked.status_code == 409
    assert blocked.json()["error"] == "evidence_signoff_required"

    # Sign off requires non-blank evidence reference and reason
    bad_sign = post_json(
        finance,
        TERMS_SIGN_OFF_URL,
        {
            "grant_id": grant.pk,
            "terms_id": draft["id"],
            "revision": draft["revision"],
            "payout_evidence_ref": "  ",
            "reason": "Verified bank letter",
        },
    )
    assert bad_sign.status_code == 400

    signed = post_json(
        finance,
        TERMS_SIGN_OFF_URL,
        {
            "grant_id": grant.pk,
            "terms_id": draft["id"],
            "revision": draft["revision"],
            "payout_evidence_ref": "EVD-101",
            "payout_evidence_note": "IBAN verified",
            "reason": "Signed payout evidence",
        },
    )
    assert signed.status_code == 200, signed.content
    draft = signed.json()["terms"]
    assert draft["revision"] == 2
    assert draft["payout_evidence_signed_off_by_id"] == user.pk
    assert draft["payout_evidence_signed_off_at"] is not None

    # Updating a signed draft clears sign-off so altered terms cannot reuse stale sign-off
    edited = post_json(
        finance,
        TERMS_UPDATE_URL,
        {
            "grant_id": grant.pk,
            "terms_id": draft["id"],
            "revision": draft["revision"],
            "commission_rate_percent": "12.50",
            "reason": "Negotiated rate update",
        },
    )
    assert edited.status_code == 200, edited.content
    draft = edited.json()["terms"]
    assert draft["revision"] == 3
    assert draft["commission_rate_percent"] == "12.5000"
    assert draft["payout_evidence_signed_off_at"] is None

    # Stale revision update fails with 409
    stale = post_json(
        finance,
        TERMS_UPDATE_URL,
        {
            "grant_id": grant.pk,
            "terms_id": draft["id"],
            "revision": 2,
            "commission_rate_percent": "15.00",
            "reason": "Stale edit",
        },
    )
    assert stale.status_code == 409
    assert stale.json()["error"] == "stale_revision"

    # Re-sign-off required before activation
    still_blocked = post_json(
        finance,
        TERMS_APPROVE_URL,
        {
            "grant_id": grant.pk,
            "terms_id": draft["id"],
            "revision": draft["revision"],
            "reason": "Try without re-signoff",
        },
    )
    assert still_blocked.status_code == 409
    assert still_blocked.json()["error"] == "evidence_signoff_required"

    resigned = post_json(
        finance,
        TERMS_SIGN_OFF_URL,
        {
            "grant_id": grant.pk,
            "terms_id": draft["id"],
            "revision": draft["revision"],
            "payout_evidence_ref": "EVD-101-REV2",
            "payout_evidence_note": "Updated addendum verified",
            "reason": "Re-signed after rate edit",
        },
    )
    assert resigned.status_code == 200
    draft = resigned.json()["terms"]

    approved = post_json(
        finance,
        TERMS_APPROVE_URL,
        {
            "grant_id": grant.pk,
            "terms_id": draft["id"],
            "revision": draft["revision"],
            "reason": "Activate negotiated terms",
        },
    )
    assert approved.status_code == 200, approved.content
    active = approved.json()["terms"]
    assert active["status"] == "approved"
    assert active["approved_by_id"] == user.pk
    assert active["approved_at"] is not None

    # Approved terms are strictly immutable against retroactive edits, re-sign-off, re-approval
    for url, extra in (
        (TERMS_UPDATE_URL, {"commission_rate_percent": "5.00"}),
        (TERMS_SIGN_OFF_URL, {"payout_evidence_ref": "EVD-FAKE"}),
        (TERMS_APPROVE_URL, {}),
    ):
        denied = post_json(
            finance,
            url,
            {
                "grant_id": grant.pk,
                "terms_id": active["id"],
                "revision": active["revision"],
                "reason": "Retroactive attempt",
                **extra,
            },
        )
        assert denied.status_code == 409, (url, denied.status_code, denied.content)
        assert denied.json()["error"] == "terms_immutable"

    # Reject backdated draft creation
    past = create_terms_draft_via_http(
        finance,
        grant,
        seeded,
        effective_from=(timezone.now() - timedelta(days=1)).isoformat(),
        reason="Backdated attempt",
    )
    assert past.status_code == 409
    assert past.json()["error"] == "retroactive_effective_date"


def test_date_boundaries_overlaps_and_prospective_superseding(seeded, settings):
    from datetime import datetime, timedelta

    from apps.finance.tests.fixtures import approve_terms_via_http, create_terms_draft_via_http

    settings.CATALOG_CURRENCIES = ["ILS", "USD"]
    finance, _, grant = finance_staff_client()

    t0 = datetime(2027, 1, 1, 0, 0, 0, tzinfo=UTC)
    t1 = datetime(2027, 2, 1, 0, 0, 0, tzinfo=UTC)
    t2 = datetime(2027, 3, 1, 0, 0, 0, tzinfo=UTC)

    term_a = approve_terms_via_http(
        finance,
        grant,
        seeded,
        commission_rate_percent="10.00",
        effective_from="2027-01-01",
        effective_to="2027-02-01",
    )
    assert term_a["effective_from"] == t0.isoformat()
    assert term_a["effective_to"] == t1.isoformat()

    term_b = approve_terms_via_http(
        finance,
        grant,
        seeded,
        commission_rate_percent="12.00",
        effective_from="2027-02-01",
        effective_to=None,
    )

    def lookup(at, currency="ILS"):
        resp = finance.get(
            TERMS_LIST_URL,
            {"restaurant_id": str(seeded.pk), "currency": currency, "at": at.isoformat()},
        )
        assert resp.status_code == 200, resp.content
        return resp.json()["applicable"]

    assert lookup(t0 - timedelta(microseconds=1)) is None
    assert lookup(t0)["id"] == term_a["id"]
    assert lookup(t1 - timedelta(microseconds=1))["id"] == term_a["id"]
    assert lookup(t1)["id"] == term_b["id"]

    def try_approve(start, end=None, currency="ILS"):
        created = create_terms_draft_via_http(
            finance,
            grant,
            seeded,
            currency=currency,
            commission_rate_percent="15.00",
            effective_from=start,
            effective_to=end,
            payout_evidence_ref="EVD-OVERLAP",
        )
        assert created.status_code == 201, created.content
        draft = created.json()["terms"]
        signed = post_json(
            finance,
            TERMS_SIGN_OFF_URL,
            {
                "grant_id": grant.pk,
                "terms_id": draft["id"],
                "revision": draft["revision"],
                "payout_evidence_ref": "EVD-OVERLAP",
                "reason": "Signed for overlap check",
            },
        )
        assert signed.status_code == 200
        draft = signed.json()["terms"]
        return post_json(
            finance,
            TERMS_APPROVE_URL,
            {
                "grant_id": grant.pk,
                "terms_id": draft["id"],
                "revision": draft["revision"],
                "reason": "Attempt activation",
            },
        )

    for start, end in (
        ("2027-01-01", "2027-01-15"),
        ("2027-01-15", "2027-02-01"),
        ("2026-12-28", "2027-01-02"),
        ("2027-02-01", None),
        ("2027-02-15", "2027-03-01"),
    ):
        conflict = try_approve(start, end)
        assert conflict.status_code == 409, (start, end, conflict.status_code, conflict.content)
        assert conflict.json()["error"] in ("terms_overlap", "terms_conflict")

    # Prospective open-ended agreement C supersedes B at t2 without mutating B
    term_c = approve_terms_via_http(
        finance,
        grant,
        seeded,
        commission_rate_percent="14.00",
        effective_from="2027-03-01",
        effective_to=None,
    )
    all_terms = {
        item["id"]: item
        for item in finance.get(
            TERMS_LIST_URL, {"restaurant_id": str(seeded.pk), "currency": "ILS"}
        ).json()["terms"]
    }
    assert all_terms[term_b["id"]]["effective_to"] is None
    assert lookup(t2 - timedelta(microseconds=1))["id"] == term_b["id"]
    assert lookup(t2)["id"] == term_c["id"]

    # Same window in another currency is independent
    term_usd = approve_terms_via_http(
        finance,
        grant,
        seeded,
        currency="USD",
        commission_rate_percent="8.00",
        effective_from="2027-01-01",
    )
    assert lookup(t0, currency="USD")["id"] == term_usd["id"]
    assert lookup(t0, currency="ILS")["id"] == term_a["id"]


@pytest.mark.django_db(transaction=True)
def test_concurrent_approvals_for_same_window_allow_only_one(seeded):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from django.db import close_old_connections

    from apps.finance.tests.fixtures import create_terms_draft_via_http

    fin_a, _, grant_a = finance_staff_client("fin-a@example.test")
    fin_b, _, grant_b = finance_staff_client("fin-b@example.test")

    drafts = []
    for client, grant, rate in ((fin_a, grant_a, "10.00"), (fin_b, grant_b, "11.00")):
        created = create_terms_draft_via_http(
            client,
            grant,
            seeded,
            commission_rate_percent=rate,
            effective_from="2027-06-01T00:00:00Z",
            payout_evidence_ref="EVD-RACE",
        )
        assert created.status_code == 201
        draft = created.json()["terms"]
        signed = post_json(
            client,
            TERMS_SIGN_OFF_URL,
            {
                "grant_id": grant.pk,
                "terms_id": draft["id"],
                "revision": draft["revision"],
                "payout_evidence_ref": "EVD-RACE",
                "reason": "Signed before race",
            },
        )
        assert signed.status_code == 200
        drafts.append((client, grant, signed.json()["terms"]))

    barrier = Barrier(2, timeout=5)

    def approve_one(entry):
        client, grant, draft = entry
        close_old_connections()
        try:
            barrier.wait()
            resp = post_json(
                client,
                TERMS_APPROVE_URL,
                {
                    "grant_id": grant.pk,
                    "terms_id": draft["id"],
                    "revision": draft["revision"],
                    "reason": "Race activation",
                },
            )
            return resp.status_code
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(approve_one, drafts))

    assert sorted(results) == [200, 409], results
    listed = fin_a.get(
        TERMS_LIST_URL, {"restaurant_id": str(seeded.pk), "status": "approved"}
    ).json()["terms"]
    assert len(listed) == 1


def _customer_with_address():
    from apps.accounts.tests.test_addresses import create

    customer, _, _ = staff_cookie_client("buyer@example.test", role="customer")
    (home,) = create(customer)
    return customer, home


def _make_priced_item(restaurant, price="100.00"):
    from decimal import Decimal

    item = restaurant.sections.first().items.first()
    item.price_amount = Decimal(price)
    item.groups = []
    item.save(update_fields=["price_amount", "groups"])
    return item


def test_checkout_without_terms_succeeds_but_is_ineligible_for_settlement(seeded):
    from apps.delivery.tests.test_coverage import area
    from apps.finance.tests.fixtures import place_order_via_http

    finance, _, _ = finance_staff_client()
    customer, home = _customer_with_address()
    area(seeded, fee="0.00")
    item = _make_priced_item(seeded, "100.00")

    placed = place_order_via_http(customer, seeded, item, address=home, quantity=1)
    assert placed.status_code == 201, placed.content
    order = placed.json()
    assert order["subtotal"] == "100.00"
    assert order["total"] == "100.00"

    check = finance.get(TERMS_SETTLEMENT_CHECK_URL, {"reference": order["reference"]})
    assert check.status_code == 409, check.content
    assert check.json()["eligible"] is False
    assert check.json()["error"] == "settlement_ineligible"
    assert check.json()["reason"] == "no_approved_terms"

    listed = finance.get(TERMS_ORDERS_URL, {"reference": order["reference"]})
    assert listed.status_code == 200
    (snap,) = listed.json()["orders"]
    assert snap["order_id"] == order["id"]
    assert snap["terms_id"] is None
    assert snap["settlement_eligible"] is False
    assert snap["ineligible_reason"] == "no_approved_terms"
    assert snap["platform_commission"] is None


def test_checkout_freezes_terms_and_future_changes_leave_existing_receipt_unchanged(
    seeded, settings
):
    from datetime import timedelta
    from unittest.mock import patch

    from apps.delivery.tests.test_coverage import area
    from apps.finance.tests.fixtures import (
        ORDERS_URL,
        approve_terms_via_http,
        place_order_via_http,
    )

    finance, _, grant = finance_staff_client()
    customer, home = _customer_with_address()
    area(seeded, fee="0.00")
    item = _make_priced_item(seeded, "100.00")

    # Approve 10% on merchandise_subtotal, no fee -> 10.00 platform, 90.00 restaurant
    first_terms = approve_terms_via_http(
        finance,
        grant,
        seeded,
        currency="ILS",
        commission_basis="merchandise_subtotal",
        commission_rate_percent="10.00",
        delivery_responsibility="merchant",
        fee_allocation="delivery_owner",
        discount_funding="restaurant",
        rounding_policy="HALF_EVEN",
        effective_immediately=True,
        payout_evidence_ref="EVD-10PCT",
    )

    placed_1 = place_order_via_http(customer, seeded, item, address=home, quantity=1)
    assert placed_1.status_code == 201, placed_1.content
    order_1 = placed_1.json()

    check_1 = finance.get(TERMS_SETTLEMENT_CHECK_URL, {"order_id": order_1["id"]})
    assert check_1.status_code == 200, check_1.content
    snap_1 = check_1.json()["snapshot"]
    assert check_1.json()["eligible"] is True
    assert snap_1["terms_id"] == first_terms["id"]
    assert snap_1["commission_basis"] == "merchandise_subtotal"
    assert snap_1["commission_rate_percent"] == "10.0000"
    assert snap_1["commission_basis_amount"] == "100.00"
    assert snap_1["platform_commission"] == "10.00"
    assert snap_1["restaurant_merchandise_net"] == "90.00"
    assert snap_1["restaurant_net_amount"] == "90.00"
    assert snap_1["platform_net_amount"] == "10.00"
    assert snap_1["fee_driver_amount"] == "0.00"
    assert snap_1["payout_evidence_ref"] == "EVD-10PCT"

    # Approve prospective terms at 25% starting shortly in the future (within quote TTL)
    from django.utils import timezone

    switch_at = (timezone.now() + timedelta(minutes=2)).replace(microsecond=0)
    second_terms = approve_terms_via_http(
        finance,
        grant,
        seeded,
        currency="ILS",
        commission_basis="merchandise_subtotal",
        commission_rate_percent="25.00",
        delivery_responsibility="platform",
        fee_allocation="platform",
        discount_funding="platform",
        discount_platform_share_percent="100.00",
        rounding_policy="HALF_UP",
        effective_from=switch_at.isoformat(),
        payout_evidence_ref="EVD-25PCT",
    )

    # Order placed just before cutoff still gets 10%
    with patch("apps.orders.placement.timezone.now", return_value=switch_at - timedelta(seconds=1)):
        before_resp = place_order_via_http(customer, seeded, item, address=home, quantity=1)
    assert before_resp.status_code == 201, before_resp.content
    before_snap = finance.get(
        TERMS_SETTLEMENT_CHECK_URL, {"order_id": before_resp.json()["id"]}
    ).json()["snapshot"]
    assert before_snap["terms_id"] == first_terms["id"]
    assert before_snap["platform_commission"] == "10.00"

    # Order placed at exact cutoff gets 25%
    with patch("apps.orders.placement.timezone.now", return_value=switch_at):
        after_resp = place_order_via_http(customer, seeded, item, address=home, quantity=1)
    assert after_resp.status_code == 201, after_resp.content
    after_snap = finance.get(
        TERMS_SETTLEMENT_CHECK_URL, {"order_id": after_resp.json()["id"]}
    ).json()["snapshot"]
    assert after_snap["terms_id"] == second_terms["id"]
    assert after_snap["commission_rate_percent"] == "25.0000"
    assert after_snap["platform_commission"] == "25.00"
    assert after_snap["restaurant_net_amount"] == "75.00"
    assert after_snap["platform_net_amount"] == "25.00"

    # Existing order 1 receipt and frozen snapshot remain unchanged
    receipt_1 = customer.get(f"{ORDERS_URL}/{order_1['id']}")
    assert receipt_1.status_code == 200
    assert receipt_1.json()["total"] == order_1["total"]
    assert receipt_1.json()["subtotal"] == order_1["subtotal"]
    rechecked_1 = finance.get(TERMS_SETTLEMENT_CHECK_URL, {"order_id": order_1["id"]}).json()[
        "snapshot"
    ]
    assert rechecked_1 == snap_1

    # Currency mismatch on USD terms does not apply to ILS order
    settings.CATALOG_CURRENCIES = ["ILS", "USD"]
    approve_terms_via_http(
        finance,
        grant,
        seeded,
        currency="USD",
        commission_rate_percent="5.00",
        effective_from=(switch_at + timedelta(seconds=5)).isoformat(),
    )
    with patch(
        "apps.orders.placement.timezone.now", return_value=switch_at + timedelta(seconds=10)
    ):
        ils_resp = place_order_via_http(customer, seeded, item, address=home, quantity=1)
    ils_snap = finance.get(TERMS_SETTLEMENT_CHECK_URL, {"order_id": ils_resp.json()["id"]}).json()[
        "snapshot"
    ]
    assert ils_snap["currency"] == "ILS"
    assert ils_snap["terms_id"] == second_terms["id"]


@pytest.mark.parametrize(
    ("price", "rate", "rounding", "expected_commission", "expected_restaurant_net"),
    [
        # 33.25 * 10% = 3.325
        ("33.25", "10.00", "HALF_EVEN", "3.32", "29.93"),
        ("33.25", "10.00", "HALF_UP", "3.33", "29.92"),
        ("33.25", "10.00", "DOWN", "3.32", "29.93"),
        ("33.25", "10.00", "HALF_DOWN", "3.32", "29.93"),
        # 33.35 * 10% = 3.335
        ("33.35", "10.00", "HALF_EVEN", "3.34", "30.01"),
        ("33.35", "10.00", "HALF_UP", "3.34", "30.01"),
        ("33.35", "10.00", "DOWN", "3.33", "30.02"),
        ("33.35", "10.00", "HALF_DOWN", "3.33", "30.02"),
    ],
)
def test_exact_monetary_rounding_policies_through_checkout_http(
    seeded, price, rate, rounding, expected_commission, expected_restaurant_net
):
    from apps.delivery.tests.test_coverage import area
    from apps.finance.tests.fixtures import approve_terms_via_http, place_order_via_http

    finance, _, grant = finance_staff_client()
    customer, home = _customer_with_address()
    area(seeded, fee="0.00")
    item = _make_priced_item(seeded, price)

    approve_terms_via_http(
        finance,
        grant,
        seeded,
        commission_basis="merchandise_subtotal",
        commission_rate_percent=rate,
        rounding_policy=rounding,
        effective_immediately=True,
    )
    placed = place_order_via_http(customer, seeded, item, address=home, quantity=1)
    assert placed.status_code == 201, placed.content
    snap = finance.get(TERMS_SETTLEMENT_CHECK_URL, {"order_id": placed.json()["id"]}).json()[
        "snapshot"
    ]
    assert snap["platform_commission"] == expected_commission
    assert snap["restaurant_net_amount"] == expected_restaurant_net
    assert snap["platform_net_amount"] == expected_commission


@pytest.mark.parametrize(
    (
        "basis",
        "delivery_responsibility",
        "fee_allocation",
        "expected_owner",
        "expected_basis",
        "expected_commission",
        "expected_fee_platform",
        "expected_fee_restaurant",
        "expected_fee_driver",
        "expected_restaurant_net",
        "expected_platform_net",
    ),
    [
        # subtotal=100.00, fee=5.00, mode=merchant, rate=10%
        (
            "subtotal_plus_fee",
            "merchant",
            "delivery_owner",
            "merchant",
            "105.00",
            "10.50",
            "0.00",
            "5.00",
            "0.00",
            "94.50",
            "10.50",
        ),
        (
            "merchandise_subtotal",
            "fulfillment_mode",
            "platform",
            "merchant",
            "100.00",
            "10.00",
            "5.00",
            "0.00",
            "0.00",
            "90.00",
            "15.00",
        ),
        (
            "merchandise_subtotal",
            "platform",
            "driver",
            "platform",
            "100.00",
            "10.00",
            "0.00",
            "0.00",
            "5.00",
            "90.00",
            "10.00",
        ),
    ],
)
def test_fee_allocation_and_basis_through_checkout_http(
    seeded,
    basis,
    delivery_responsibility,
    fee_allocation,
    expected_owner,
    expected_basis,
    expected_commission,
    expected_fee_platform,
    expected_fee_restaurant,
    expected_fee_driver,
    expected_restaurant_net,
    expected_platform_net,
):
    from decimal import Decimal

    from apps.delivery.tests.test_coverage import area
    from apps.finance.tests.fixtures import approve_terms_via_http, place_order_via_http

    finance, _, grant = finance_staff_client()
    customer, home = _customer_with_address()
    area(seeded, fee="5.00")
    item = _make_priced_item(seeded, "100.00")

    approve_terms_via_http(
        finance,
        grant,
        seeded,
        commission_basis=basis,
        commission_rate_percent="10.00",
        delivery_responsibility=delivery_responsibility,
        fee_allocation=fee_allocation,
        rounding_policy="HALF_EVEN",
        effective_immediately=True,
    )
    placed = place_order_via_http(customer, seeded, item, address=home, quantity=1)
    assert placed.status_code == 201, placed.content
    snap = finance.get(TERMS_SETTLEMENT_CHECK_URL, {"order_id": placed.json()["id"]}).json()[
        "snapshot"
    ]
    assert snap["effective_delivery_owner"] == expected_owner
    assert snap["commission_basis_amount"] == expected_basis
    assert snap["platform_commission"] == expected_commission
    assert snap["fee_platform_amount"] == expected_fee_platform
    assert snap["fee_restaurant_amount"] == expected_fee_restaurant
    assert snap["fee_driver_amount"] == expected_fee_driver
    assert snap["restaurant_net_amount"] == expected_restaurant_net
    assert snap["platform_net_amount"] == expected_platform_net
    assert Decimal(snap["restaurant_net_amount"]) + Decimal(snap["platform_net_amount"]) + Decimal(
        snap["fee_driver_amount"]
    ) == Decimal(snap["total"])


def test_staff_html_terms_console_supports_workflow_bilingual_and_csrf(seeded):
    from apps.delivery.tests.test_coverage import area
    from apps.finance.tests.fixtures import place_order_via_http

    finance, _, grant = finance_staff_client(language="en")
    page = finance.get(TERMS_CONSOLE_URL)
    assert page.status_code == 200
    assert "text/html" in page["Content-Type"]
    assert "DENY" == page["X-Frame-Options"]
    assert "no-store" in page["Cache-Control"]
    assert "nonce-" in page["Content-Security-Policy"]
    html = page.content.decode()
    assert "Commercial terms" in html
    assert str(seeded.pk) in html

    create_resp = finance.post(
        TERMS_CONSOLE_URL,
        {
            "grant_id": grant.pk,
            "action": "create",
            "restaurant_id": str(seeded.pk),
            "currency": "ILS",
            "commission_basis": "merchandise_subtotal",
            "commission_rate_percent": "10.00",
            "delivery_responsibility": "merchant",
            "fee_allocation": "delivery_owner",
            "discount_funding": "restaurant",
            "discount_platform_share_percent": "0.00",
            "rounding_policy": "HALF_EVEN",
            "effective_immediately": "on",
            "payout_evidence_ref": "EVD-HTML-1",
            "payout_evidence_note": "Signed bank letter",
            "reason": "Draft from console",
        },
    )
    assert create_resp.status_code == 201, create_resp.content
    assert "EVD-HTML-1" in create_resp.content.decode()
    terms_id = finance.get(TERMS_LIST_URL, {"restaurant_id": str(seeded.pk)}).json()["terms"][0][
        "id"
    ]

    early_approve = finance.post(
        TERMS_CONSOLE_URL,
        {
            "grant_id": grant.pk,
            "action": "approve",
            "terms_id": terms_id,
            "revision": "1",
            "reason": "Before sign-off",
        },
    )
    assert early_approve.status_code == 409
    assert "evidence" in early_approve.content.decode().lower()

    signed = finance.post(
        TERMS_CONSOLE_URL,
        {
            "grant_id": grant.pk,
            "action": "sign_off",
            "terms_id": terms_id,
            "revision": "1",
            "payout_evidence_ref": "EVD-HTML-1",
            "payout_evidence_note": "Verified IBAN",
            "reason": "Sign off in console",
        },
    )
    assert signed.status_code == 200
    assert "Verified IBAN" in signed.content.decode()

    approved = finance.post(
        TERMS_CONSOLE_URL,
        {
            "grant_id": grant.pk,
            "action": "approve",
            "terms_id": terms_id,
            "revision": "2",
            "reason": "Approve in console",
        },
    )
    assert approved.status_code == 200
    approved_html = approved.content.decode()
    assert "Immutable" in approved_html
    assert f'name="terms_id" value="{terms_id}"' not in approved_html

    retro = finance.post(
        TERMS_CONSOLE_URL,
        {
            "grant_id": grant.pk,
            "action": "update",
            "terms_id": terms_id,
            "revision": "3",
            "commission_rate_percent": "5.00",
            "reason": "Try retroactive edit",
        },
    )
    assert retro.status_code == 409
    assert "immutable" in retro.content.decode().lower()

    customer, home = _customer_with_address()
    area(seeded, fee="0.00")
    item = _make_priced_item(seeded, "100.00")
    placed = place_order_via_http(customer, seeded, item, address=home, quantity=1)
    assert placed.status_code == 201
    ref = placed.json()["reference"]

    filtered = finance.get(TERMS_CONSOLE_URL, {"reference": ref})
    assert filtered.status_code == 200
    filtered_html = filtered.content.decode()
    for text in (ref, "Eligible", "EVD-HTML-1", "10.00", "90.00"):
        assert text in filtered_html

    # Arabic finance staff sees RTL Arabic console
    ar_finance, _, _ = finance_staff_client("fin-ar@example.test", language="ar")
    ar_html = ar_finance.get(TERMS_CONSOLE_URL).content.decode()
    assert 'lang="ar" dir="rtl"' in ar_html

    # Enforced CSRF rejects state-changing POST without token
    csrf_client = Client(enforce_csrf_checks=True)
    csrf_client.cookies.load(finance.cookies.output(header="", sep="; "))
    assert (
        csrf_client.post(
            TERMS_CONSOLE_URL,
            {"grant_id": grant.pk, "action": "create"},
        ).status_code
        == 403
    )
