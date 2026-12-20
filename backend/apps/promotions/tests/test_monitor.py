"""Tests for promotion campaign usage dashboard and API."""

from decimal import Decimal
from uuid import uuid4

import pytest
from django.test import Client

from apps.orders.models import Order
from apps.promotions.models import Campaign, CampaignVersion

from .support import (
    login,
    make_restaurant,
    make_user,
    offer,
    post_offer,
    reviewer_client,
    workspace_client,
)

pytestmark = pytest.mark.django_db

OWNER_USAGE_URL = "/api/v1/workspace/promotions/usage"
OWNER_MONITOR_URL = "/api/v1/workspace/promotions/monitor"
PLATFORM_USAGE_URL = "/api/v1/staff/promotions/usage"
PLATFORM_MONITOR_URL = "/api/v1/staff/console/promotions/usage"


def _create_active_campaign(owner, grant, *, code="SAVE10", **overrides):
    created = post_offer(owner, grant, offer(code=code, **overrides))
    assert created.status_code == 200, created.content
    campaign = Campaign.objects.get(pk=created.json()["id"])
    version = campaign.versions.get()
    version.status = CampaignVersion.Status.APPROVED
    version.save()
    campaign.active_version = version
    campaign.status = Campaign.Status.APPROVED
    campaign.save()
    return campaign


def _make_order(
    *,
    customer,
    restaurant,
    campaign,
    discount="10.00",
    order_status="awaiting_acceptance",
    payment_status="cash_due",
    submission_key=None,
    currency="ILS",
):
    disc = Decimal(str(discount))
    subtotal = Decimal("60.00")
    total = subtotal - disc
    return Order.objects.create(
        customer=customer,
        restaurant=restaurant,
        submission_key=submission_key or f"sub-{uuid4().hex}",
        request_fingerprint="f" * 64,
        quote_digest=uuid4().hex + uuid4().hex,
        payment_method="cash_on_delivery",
        order_status=order_status,
        delivery_status="pending",
        payment_status=payment_status,
        restaurant_name={"en": restaurant.name_en, "ar": restaurant.name_ar},
        restaurant_slug=restaurant.slug,
        lines=[],
        promotion={
            "campaign_id": str(campaign.pk),
            "code": campaign.code,
            "platform_percent": "40.00",
            "discount": f"{disc:.2f}",
            "allocations": [],
        },
        destination={},
        fulfillment_mode="delivery",
        subtotal=subtotal,
        fee=Decimal("0.00"),
        discount=disc,
        total=total,
        minimum_subtotal=Decimal("0.00"),
        currency=currency,
    )


def test_owner_usage_separates_reserved_consumed_and_unlimited_vs_zero():
    restaurant = make_restaurant("monitor-alpha")
    owner, _, grant = workspace_client(restaurant=restaurant, member_role="owner")
    customer = make_user("buyer@example.test")

    limited = _create_active_campaign(
        owner,
        grant,
        code="LIMIT2",
        budget="50.00",
        max_uses="2",
    )
    unlimited = _create_active_campaign(
        owner,
        grant,
        code="UNLIM",
        budget="100.00",
        max_uses="",
    )

    # Limited: 1 reserved (10.00) + 1 consumed (15.00) -> 0 remaining uses, 25.00 remaining budget
    _make_order(
        customer=customer,
        restaurant=restaurant,
        campaign=limited,
        discount="10.00",
        order_status="awaiting_acceptance",
    )
    _make_order(
        customer=customer,
        restaurant=restaurant,
        campaign=limited,
        discount="15.00",
        order_status="accepted",
    )

    # Unlimited: 0 orders -> remaining_uses is None (not 0), unlimited_uses is True
    response = owner.get(OWNER_USAGE_URL, {"grant_id": grant.pk})

    assert response.status_code == 200, response.content
    rows = {row["code"]: row for row in response.json()["campaigns"]}
    assert set(rows) == {"LIMIT2", "UNLIM"}

    lim = rows["LIMIT2"]
    assert lim["id"] == str(limited.pk)
    assert lim["currency"] == "ILS"
    assert lim["budget"] == "50.00"
    assert lim["max_uses"] == 2
    assert lim["unlimited_uses"] is False
    assert lim["reserved_count"] == 1
    assert lim["consumed_count"] == 1
    assert lim["used_count"] == 2
    assert lim["remaining_uses"] == 0
    assert lim["reserved_amount"] == "10.00"
    assert lim["consumed_amount"] == "15.00"
    assert lim["used_amount"] == "25.00"
    assert lim["remaining_budget"] == "25.00"
    assert lim["uses_exhausted"] is True
    assert lim["budget_exhausted"] is False

    unl = rows["UNLIM"]
    assert unl["id"] == str(unlimited.pk)
    assert unl["currency"] == "ILS"
    assert unl["budget"] == "100.00"
    assert unl["max_uses"] is None
    assert unl["unlimited_uses"] is True
    assert unl["reserved_count"] == 0
    assert unl["consumed_count"] == 0
    assert unl["remaining_uses"] is None
    assert unl["reserved_amount"] == "0.00"
    assert unl["consumed_amount"] == "0.00"
    assert unl["remaining_budget"] == "100.00"
    assert unl["uses_exhausted"] is False
    assert unl["budget_exhausted"] is False


def test_owner_usage_enforces_scope_and_cross_restaurant_isolation():
    alpha = make_restaurant("iso-alpha")
    beta = make_restaurant("iso-beta")
    owner_a, _, grant_a = workspace_client(restaurant=alpha, member_role="owner")
    owner_b, _, grant_b = workspace_client(restaurant=beta, member_role="owner")
    kitchen_a, _, kitchen_grant = workspace_client(restaurant=alpha, member_role="kitchen")
    manager_a, _, manager_grant = workspace_client(restaurant=alpha, member_role="manager")

    customer = make_user("cust-iso@example.test")
    customer_grant = customer.grants.create(role="customer")
    customer_client = Client()
    login(customer_client, customer.email)

    camp_a = _create_active_campaign(owner_a, grant_a, code="ALPHA1")
    camp_b = _create_active_campaign(owner_b, grant_b, code="BETA1")

    assert Client().get(OWNER_USAGE_URL).status_code == 401
    assert customer_client.get(OWNER_USAGE_URL, {"grant_id": customer_grant.pk}).status_code == 403
    assert kitchen_a.get(OWNER_USAGE_URL, {"grant_id": kitchen_grant.pk}).status_code == 403
    assert manager_a.get(OWNER_USAGE_URL, {"grant_id": manager_grant.pk}).status_code == 403
    assert owner_a.get(OWNER_USAGE_URL).status_code == 403
    assert owner_a.get(OWNER_USAGE_URL, {"grant_id": grant_b.pk}).status_code == 403

    # List shows only own restaurant campaigns
    list_a = owner_a.get(OWNER_USAGE_URL, {"grant_id": grant_a.pk})
    assert list_a.status_code == 200
    assert [row["id"] for row in list_a.json()["campaigns"]] == [str(camp_a.pk)]

    # Single campaign_id filter works for own campaign and returns 404 for foreign campaign
    own = owner_a.get(OWNER_USAGE_URL, {"grant_id": grant_a.pk, "campaign_id": str(camp_a.pk)})
    assert own.status_code == 200
    assert [row["id"] for row in own.json()["campaigns"]] == [str(camp_a.pk)]

    foreign = owner_a.get(OWNER_USAGE_URL, {"grant_id": grant_a.pk, "campaign_id": str(camp_b.pk)})
    assert foreign.status_code == 404

    assert (
        owner_a.get(OWNER_USAGE_URL, {"grant_id": grant_a.pk, "campaign_id": "bad"}).status_code
        == 400
    )
    assert owner_a.get(OWNER_USAGE_URL, {"grant_id": grant_a.pk, "extra": "1"}).status_code == 400


def test_platform_usage_requires_operations_with_mfa_and_lists_applicable_campaigns():
    alpha = make_restaurant("plat-alpha")
    beta = make_restaurant("plat-beta")
    owner_a, _, grant_a = workspace_client(restaurant=alpha, member_role="owner")
    owner_b, _, grant_b = workspace_client(restaurant=beta, member_role="owner")
    camp_a = _create_active_campaign(owner_a, grant_a, code="P_ALPHA")
    camp_b = _create_active_campaign(owner_b, grant_b, code="P_BETA")

    # Operations staff with MFA (via can_manage=False, operations=True)
    ops_user = make_user("ops-promo@example.test")
    ops_grant = ops_user.grants.create(role="platform", operations=True)
    ops_client = Client()
    login(ops_client, ops_user.email)
    # Without MFA, even selecting/calling must be rejected
    admin_client, _, admin_grant = reviewer_client(
        email="admin-promo@example.test", can_manage=True
    )
    support_client, _, support_grant = reviewer_client(
        email="support-promo@example.test", can_manage=False
    )
    support_grant.support = True
    support_grant.save(update_fields=["support"])

    assert ops_client.get(PLATFORM_USAGE_URL, {"grant_id": ops_grant.pk}).status_code == 403
    assert Client().get(PLATFORM_USAGE_URL).status_code == 401
    assert owner_a.get(PLATFORM_USAGE_URL, {"grant_id": grant_a.pk}).status_code == 403
    assert support_client.get(PLATFORM_USAGE_URL, {"grant_id": support_grant.pk}).status_code == 403
    assert admin_client.get(PLATFORM_USAGE_URL).status_code == 403
    assert admin_client.get(PLATFORM_USAGE_URL, {"grant_id": grant_a.pk}).status_code == 403

    listed = admin_client.get(PLATFORM_USAGE_URL, {"grant_id": admin_grant.pk})
    assert listed.status_code == 200, listed.content
    ids = {row["id"] for row in listed.json()["campaigns"]}
    assert {str(camp_a.pk), str(camp_b.pk)} <= ids

    single = admin_client.get(
        PLATFORM_USAGE_URL, {"grant_id": admin_grant.pk, "campaign_id": str(camp_b.pk)}
    )
    assert single.status_code == 200
    assert [row["id"] for row in single.json()["campaigns"]] == [str(camp_b.pk)]
    assert single.json()["campaigns"][0]["restaurant_slug"] == "plat-beta"

    assert (
        admin_client.get(
            PLATFORM_USAGE_URL, {"grant_id": admin_grant.pk, "campaign_id": str(uuid4())}
        ).status_code
        == 404
    )


def test_html_monitor_renders_usage_and_distinguishes_unlimited_from_zero():
    restaurant = make_restaurant("html-alpha")
    owner, _, grant = workspace_client(restaurant=restaurant, member_role="owner", language="en")
    customer = make_user("html-buyer@example.test")

    limited = _create_active_campaign(
        owner, grant, code="EXHAUSTED1", budget="20.00", max_uses="1", per_account_limit="1"
    )
    _create_active_campaign(owner, grant, code="UNLIM1", budget="100.00", max_uses="")
    _make_order(
        customer=customer,
        restaurant=restaurant,
        campaign=limited,
        discount="20.00",
        order_status="accepted",
    )

    admin_ar, admin_user, admin_grant = reviewer_client(email="ops-html@example.test")
    admin_user.language = "ar"
    admin_user.save(update_fields=["language"])

    owner_page = owner.get(OWNER_MONITOR_URL, {"grant_id": grant.pk})
    assert owner_page.status_code == 200, owner_page.content
    assert "text/html" in owner_page["Content-Type"]
    assert "default-src 'none'" in owner_page["Content-Security-Policy"]
    assert owner_page["X-Frame-Options"] == "DENY"
    html = owner_page.content.decode()
    assert 'dir="ltr"' in html
    assert "EXHAUSTED1" in html
    assert "UNLIM1" in html
    assert "Reserved" in html
    assert "Consumed" in html
    assert "Unlimited" in html
    assert "0.00 ILS" in html
    assert "100.00 ILS" in html

    staff_page = admin_ar.get(PLATFORM_MONITOR_URL, {"grant_id": admin_grant.pk})
    assert staff_page.status_code == 200, staff_page.content
    ar_html = staff_page.content.decode()
    assert 'dir="rtl"' in ar_html
    assert "غير محدود" in ar_html
    assert "محجوز" in ar_html
    assert "مستهلك" in ar_html

    # Cross-restaurant campaign_id denied on HTML route too
    other = make_restaurant("html-beta")
    owner_b, _, grant_b = workspace_client(restaurant=other, member_role="owner")
    camp_b = _create_active_campaign(owner_b, grant_b, code="OTHERB")
    assert (
        owner.get(
            OWNER_MONITOR_URL, {"grant_id": grant.pk, "campaign_id": str(camp_b.pk)}
        ).status_code
        == 404
    )
