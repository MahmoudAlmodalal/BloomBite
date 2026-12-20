from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

import pytest
from django.core import signing
from django.test import override_settings
from django.utils import timezone

from apps.accounts.models import User
from apps.accounts.tests import test_addresses
from apps.accounts.tests.test_addresses import create, post
from apps.cart.quotes import SALT
from apps.catalog.models import MenuItem, MenuSection, Restaurant
from apps.catalog.tests import conftest as catalog_conftest
from apps.catalog.tests.api.helpers import read
from apps.delivery.tests.test_coverage import area
from apps.orders.models import Order
from apps.promotions.models import Campaign, CampaignVersion
from apps.promotions.pricing import price_coupon

devices = test_addresses.devices
seeded = catalog_conftest.seeded

CART = "/api/v1/account/cart"
QUOTE = "/api/v1/account/quote"
REVIEW = "/api/v1/account/quote/review"


def _make_campaign(
    restaurant,
    creator,
    code="SAVE10",
    *,
    campaign_status=Campaign.Status.APPROVED,
    version_status=CampaignVersion.Status.APPROVED,
    active_from=None,
    active_until=None,
    min_spend="0.00",
    currency="ILS",
    benefit_type=CampaignVersion.BenefitType.FIXED,
    benefit_value="10.00",
    benefit_cap=None,
    budget="500.00",
    max_uses=None,
    per_account_limit=None,
    platform_funding_percent="40.00",
    restaurant_funding_percent="60.00",
    eligible_restaurants=None,
    eligible_items=None,
):
    now = timezone.now()
    campaign = Campaign.objects.create(
        code=code,
        restaurant=restaurant,
        status=campaign_status,
        created_by=creator,
    )
    version = CampaignVersion.objects.create(
        campaign=campaign,
        number=1,
        status=version_status,
        title_en="Offer",
        title_ar="عرض",
        terms_en="Terms",
        terms_ar="شروط",
        active_from=active_from or (now - timedelta(hours=1)),
        active_until=active_until or (now + timedelta(days=1)),
        min_spend=Decimal(min_spend),
        currency=currency,
        benefit_type=benefit_type,
        benefit_value=Decimal(benefit_value),
        benefit_cap=Decimal(benefit_cap) if benefit_cap is not None else None,
        budget=Decimal(budget),
        max_uses=max_uses,
        per_account_limit=per_account_limit,
        platform_funding_percent=Decimal(platform_funding_percent),
        restaurant_funding_percent=Decimal(restaurant_funding_percent),
    )
    if eligible_restaurants is not None:
        version.eligible_restaurants.set(eligible_restaurants)
    if eligible_items is not None:
        version.eligible_items.set(eligible_items)
    if version_status == CampaignVersion.Status.APPROVED:
        campaign.active_version = version
        campaign.save(update_fields=["active_version"])
    return campaign, version


def _make_other_restaurant(slug="other-spot"):
    return Restaurant.objects.create(
        slug=slug,
        name_ar="مطعم آخر",
        name_en="Other Spot",
        description_ar="وصف",
        description_en="Desc",
    )


def _make_item(restaurant, name="Salad", price="20.00", currency="ILS", *, section=None):
    if section is None:
        section = MenuSection.objects.create(
            restaurant=restaurant, name_ar=name, name_en=name, sort_order=99
        )
    return MenuItem.objects.create(
        section=section,
        is_visible=True,
        name_ar=name,
        name_en=name,
        description_ar="وصف",
        description_en="Desc",
        price_amount=Decimal(price),
        currency=currency,
    )


@pytest.fixture
def checkout(devices, seeded):
    web, _ = devices
    (home,) = create(web)
    option = area(seeded, fee="5.00")
    item_id = read(web)["sections"][0]["items"][0]["id"]
    item = MenuItem.objects.get(pk=item_id)
    item.price_amount = Decimal("50.00")
    item.save(update_fields=["price_amount"])
    line = {
        "item_id": str(item.pk),
        "restaurant_id": str(seeded.pk),
        "selections": [],
        "quantity": 1,
    }
    assert post(web, CART, revision=0, mutation_id="init", lines=[line]).status_code == 200
    from apps.accounts.models import User

    customer = User.objects.get(email="sam@example.test")
    return (
        {"revision": 1, "address_id": home["id"], "address_revision": home["revision"]},
        item,
        option,
        customer,
    )


@override_settings(PROMOTIONS_ENABLED=True, CASH_ON_DELIVERY_ENABLED=True)
def test_placement_rechecks_discount_and_replays_the_original_receipt(devices, checkout):
    web, _ = devices
    reference, item, _, customer = checkout
    campaign, _ = _make_campaign(item.section.restaurant, customer, max_uses=1)
    quote = post(web, QUOTE, **reference, coupon_code="SAVE10").json()
    review = post(web, REVIEW, quote_id=quote["quote_id"]).json()
    order = {
        "quote_id": review["quote_id"],
        "submission_key": "save",
        "payment_method": "cash_on_delivery",
    }
    campaign.status = Campaign.Status.PAUSED
    campaign.save()
    stale = post(web, "/api/v1/account/orders", **order)
    assert stale.status_code == 409
    assert stale.json()["replacement"]["total"] == "55.00"
    assert not stale.json()["replacement"]["reviewed"]
    assert web.get(CART).json()["revision"] == 1
    campaign.status = Campaign.Status.APPROVED
    campaign.save()
    first = post(web, "/api/v1/account/orders", **order)
    assert first.status_code == 201
    assert first.json()["total"] == "45.00"
    assert first.json()["promotion_code"] == "SAVE10"
    replay = post(web, "/api/v1/account/orders", **order)
    assert replay.json()["id"] == first.json()["id"]
    assert replay.json()["replayed"]


def test_quote_without_coupon_has_no_discount_and_no_coupon_fields(devices, checkout):
    web, _ = devices
    reference, item, _, customer = checkout
    with override_settings(PROMOTIONS_ENABLED=True):
        _make_campaign(item.section.restaurant, customer, code="AUTO10", benefit_value="10.00")
        resp = post(web, QUOTE, **reference)
    assert resp.status_code == 200
    body = resp.json()
    assert body["discount"] == "0.00"
    assert body["total"] == "55.00"
    assert "coupon_code" not in body
    assert "coupon_error" not in body
    assert "promotion" not in body


def test_quote_applies_valid_coupon_stores_promotion_in_token_without_leaking(devices, checkout):
    web, _ = devices
    reference, item, _, customer = checkout
    with override_settings(PROMOTIONS_ENABLED=True):
        campaign, version = _make_campaign(
            item.section.restaurant,
            customer,
            code="SAVE10",
            benefit_value="10.00",
            platform_funding_percent="40.00",
            restaurant_funding_percent="60.00",
        )
        resp = post(web, QUOTE, **reference, coupon_code="save10")
    assert resp.status_code == 200
    body = resp.json()
    assert body["coupon_code"] == "save10"
    assert "coupon_error" not in body
    assert body["discount"] == "10.00"
    assert body["total"] == "45.00"
    assert "promotion" not in body
    assert "allocations" not in body
    assert "platform_percent" not in body

    _, terms, _, _ = signing.loads(body["quote_id"], salt=SALT)
    assert terms["coupon_code"] == "save10"
    assert terms["promotion"] == {
        "campaign_id": str(campaign.pk),
        "version_id": str(version.pk),
        "code": "SAVE10",
        "platform_percent": "40.00",
        "discount": "10.00",
        "allocations": [{"discount": "10.00", "platform": "4.00", "restaurant": "6.00"}],
    }


def _record_order(customer, restaurant, campaign, version, discount="10.00", status="accepted"):
    uid = uuid4().hex
    return Order.objects.create(
        customer=customer,
        restaurant=restaurant,
        submission_key=f"sub-{uid}",
        request_fingerprint=uid[:32].ljust(64, "0"),
        quote_digest=uid.ljust(64, "1"),
        payment_method="cash_on_delivery",
        order_status=status,
        delivery_status="unassigned",
        payment_status="unpaid",
        restaurant_name={"en": restaurant.name_en, "ar": restaurant.name_ar},
        restaurant_slug=restaurant.slug,
        lines=[],
        promotion={
            "campaign_id": str(campaign.pk),
            "version_id": str(version.pk),
            "code": campaign.code,
            "platform_percent": format(version.platform_funding_percent, ".2f"),
            "discount": discount,
            "allocations": [],
        },
        destination={},
        fulfillment_mode="merchant",
        subtotal=Decimal("50.00"),
        fee=Decimal("5.00"),
        discount=Decimal(discount),
        total=Decimal("55.00") - Decimal(discount),
        minimum_subtotal=Decimal("0.00"),
        currency="ILS",
    )


def test_coupon_removal_and_invalid_type(devices, checkout):
    web, _ = devices
    reference, item, _, customer = checkout
    with override_settings(PROMOTIONS_ENABLED=True):
        _make_campaign(item.section.restaurant, customer, code="SAVE10", benefit_value="10.00")
        applied = post(web, QUOTE, **reference, coupon_code="SAVE10").json()
        assert applied["discount"] == "10.00"

        removed = post(web, QUOTE, **reference, previous_quote_id=applied["quote_id"]).json()
        assert removed["discount"] == "0.00"
        assert removed["total"] == "55.00"
        assert removed["changed"] is True
        assert "promotion_changed" in removed["reasons"]
        assert "coupon_code" not in removed
        assert "coupon_error" not in removed

        blank = post(web, QUOTE, **reference, coupon_code="   ").json()
        assert blank["discount"] == "0.00"
        assert "coupon_code" not in blank

        bad_type = post(web, QUOTE, **reference, coupon_code=123)
        assert bad_type.status_code == 400


def test_price_coupon_errors_disabled_invalid_time_currency(devices, checkout):
    _, item, _, customer = checkout
    restaurant = item.section.restaurant
    lines = [{"restaurant_id": str(restaurant.pk), "item_id": str(item.pk), "amount": "50.00"}]
    now = timezone.now()

    assert price_coupon(None, lines, "ILS", customer) == {}
    assert price_coupon("", lines, "ILS", customer) == {}
    assert price_coupon("   ", lines, "ILS", customer) == {}

    with override_settings(PROMOTIONS_ENABLED=False):
        _make_campaign(restaurant, customer, code="OFF10")
        assert price_coupon("OFF10", lines, "ILS", customer) == {
            "coupon_code": "OFF10",
            "coupon_error": "disabled",
        }

    with override_settings(PROMOTIONS_ENABLED=True):
        assert price_coupon("NOPE", lines, "ILS", customer) == {
            "coupon_code": "NOPE",
            "coupon_error": "invalid",
        }
        _make_campaign(
            restaurant,
            customer,
            code="DRAFT1",
            campaign_status=Campaign.Status.DRAFT,
            version_status=CampaignVersion.Status.DRAFT,
        )
        assert price_coupon("DRAFT1", lines, "ILS", customer)["coupon_error"] == "invalid"

        _make_campaign(
            restaurant,
            customer,
            code="PAUSED1",
            campaign_status=Campaign.Status.PAUSED,
        )
        assert price_coupon("PAUSED1", lines, "ILS", customer)["coupon_error"] == "disabled"

        _make_campaign(
            restaurant,
            customer,
            code="FUTURE1",
            active_from=now + timedelta(hours=1),
            active_until=now + timedelta(days=2),
        )
        assert price_coupon("FUTURE1", lines, "ILS", customer)["coupon_error"] == "time"

        _make_campaign(
            restaurant,
            customer,
            code="EXPIRED1",
            active_from=now - timedelta(days=2),
            active_until=now - timedelta(seconds=1),
        )
        assert price_coupon("EXPIRED1", lines, "ILS", customer)["coupon_error"] == "time"

        _make_campaign(restaurant, customer, code="USD10", currency="USD")
        assert price_coupon("USD10", lines, "ILS", customer)["coupon_error"] == "currency"


def test_price_coupon_targets_disabled_targets_and_minimum_on_mixed_basket(devices, checkout):
    web, _ = devices
    reference, eligible_item, _, customer = checkout
    restaurant = eligible_item.section.restaurant
    other_item = _make_item(restaurant, name="Drink", price="30.00", section=eligible_item.section)
    other_restaurant = _make_other_restaurant()

    cart_lines = [
        {
            "item_id": str(eligible_item.pk),
            "restaurant_id": str(restaurant.pk),
            "selections": [],
            "quantity": 1,
        },
        {
            "item_id": str(other_item.pk),
            "restaurant_id": str(restaurant.pk),
            "selections": [],
            "quantity": 1,
        },
    ]
    assert post(web, CART, revision=1, mutation_id="mixed", lines=cart_lines).status_code == 200
    mixed_ref = {**reference, "revision": 2}

    with override_settings(PROMOTIONS_ENABLED=True):
        # Other restaurant target -> target error
        _make_campaign(other_restaurant, customer, code="OTHER10")
        resp = post(web, QUOTE, **mixed_ref, coupon_code="OTHER10").json()
        assert resp["coupon_error"] == "target"
        assert resp["discount"] == "0.00"
        assert resp["total"] == "85.00"  # 50 + 30 + 5 fee

        # Item-scoped coupon: eligible subtotal is 50 (not 80!), min_spend 60 -> minimum
        _make_campaign(
            restaurant,
            customer,
            code="ITEM60",
            min_spend="60.00",
            benefit_value="10.00",
            eligible_items=[eligible_item],
        )
        min_resp = post(web, QUOTE, **mixed_ref, coupon_code="ITEM60").json()
        assert min_resp["coupon_error"] == "minimum"
        assert min_resp["discount"] == "0.00"

        # Item-scoped fixed 60 capped at eligible subtotal 50 (excludes 30 ineligible + 5 fee)
        _make_campaign(
            restaurant,
            customer,
            code="CAPSUB",
            benefit_value="60.00",
            eligible_items=[eligible_item],
            platform_funding_percent="50.00",
            restaurant_funding_percent="50.00",
        )
        cap_resp = post(web, QUOTE, **mixed_ref, coupon_code="CAPSUB").json()
        assert cap_resp["discount"] == "50.00"
        assert cap_resp["total"] == "35.00"  # 30 ineligible + 5 fee
        _, terms, _, _ = signing.loads(cap_resp["quote_id"], salt=SALT)
        assert terms["promotion"]["allocations"] == [
            {"discount": "50.00", "platform": "25.00", "restaurant": "25.00"},
            {"discount": "0.00", "platform": "0.00", "restaurant": "0.00"},
        ]

        # Disabled/hidden targeted item -> target
        hidden_item = _make_item(
            restaurant, name="Hidden", price="15.00", section=eligible_item.section
        )
        _make_campaign(restaurant, customer, code="HIDITEM", eligible_items=[hidden_item])
        MenuItem.objects.filter(pk=hidden_item.pk).update(is_visible=False)
        hid_lines = [
            {"restaurant_id": str(restaurant.pk), "item_id": str(hidden_item.pk), "amount": "15.00"}
        ]
        assert price_coupon("HIDITEM", hid_lines, "ILS", customer)["coupon_error"] == "target"

        # Suspended targeted restaurant -> target
        _make_campaign(other_restaurant, customer, code="SUSP10")
        Restaurant.objects.filter(pk=other_restaurant.pk).update(suspended=True)
        susp_lines = [
            {
                "restaurant_id": str(other_restaurant.pk),
                "item_id": str(eligible_item.pk),
                "amount": "20.00",
            }
        ]
        assert price_coupon("SUSP10", susp_lines, "ILS", customer)["coupon_error"] == "target"


def test_percentage_cap_half_up_rounding_and_exact_penny_apportionment(devices, checkout):
    _, item, _, customer = checkout
    restaurant = item.section.restaurant
    item2 = _make_item(restaurant, name="Side", price="10.00", section=item.section)
    item3 = _make_item(restaurant, name="Soup", price="10.00", section=item.section)

    with override_settings(PROMOTIONS_ENABLED=True):
        # 10.05 * 10% = 1.005 -> HALF_UP = 1.01 (banker's rounding would give 1.00)
        _make_campaign(
            restaurant,
            customer,
            code="PCT10",
            benefit_type=CampaignVersion.BenefitType.PERCENTAGE,
            benefit_value="10.00",
            platform_funding_percent="50.00",
            restaurant_funding_percent="50.00",
        )
        r1 = price_coupon(
            "PCT10",
            [{"restaurant_id": str(restaurant.pk), "item_id": str(item.pk), "amount": "10.05"}],
            "ILS",
            customer,
        )
        assert r1["promotion"]["discount"] == "1.01"
        assert r1["promotion"]["allocations"] == [
            {"discount": "1.01", "platform": "0.51", "restaurant": "0.50"}
        ]

        # Benefit cap: 50% of 50.00 = 25.00, capped at 12.00
        _make_campaign(
            restaurant,
            customer,
            code="PCTCAP",
            benefit_type=CampaignVersion.BenefitType.PERCENTAGE,
            benefit_value="50.00",
            benefit_cap="12.00",
        )
        r2 = price_coupon(
            "PCTCAP",
            [{"restaurant_id": str(restaurant.pk), "item_id": str(item.pk), "amount": "50.00"}],
            "ILS",
            customer,
        )
        assert r2["promotion"]["discount"] == "12.00"

        # 10.00 across 3 equal lines with 50/50 split -> exact penny sums
        _make_campaign(
            restaurant,
            customer,
            code="SPLIT3",
            benefit_value="10.00",
            platform_funding_percent="50.00",
            restaurant_funding_percent="50.00",
        )
        three_lines = [
            {"restaurant_id": str(restaurant.pk), "item_id": str(item.pk), "amount": "10.00"},
            {"restaurant_id": str(restaurant.pk), "item_id": str(item2.pk), "amount": "10.00"},
            {"restaurant_id": str(restaurant.pk), "item_id": str(item3.pk), "amount": "10.00"},
        ]
        r3 = price_coupon("SPLIT3", three_lines, "ILS", customer)
        allocs = r3["promotion"]["allocations"]
        assert [a["discount"] for a in allocs] == ["3.34", "3.33", "3.33"]
        assert sum(Decimal(a["discount"]) for a in allocs) == Decimal("10.00")
        assert sum(Decimal(a["platform"]) for a in allocs) == Decimal("5.00")
        assert sum(Decimal(a["restaurant"]) for a in allocs) == Decimal("5.00")
        for a in allocs:
            assert Decimal(a["platform"]) + Decimal(a["restaurant"]) == Decimal(a["discount"])


def test_usage_limits_budget_max_uses_and_per_account(devices, checkout):
    _, item, _, customer = checkout
    restaurant = item.section.restaurant
    other = User.objects.create_user("other@example.test", "secret", is_verified=True)
    lines = [{"restaurant_id": str(restaurant.pk), "item_id": str(item.pk), "amount": "50.00"}]

    with override_settings(PROMOTIONS_ENABLED=True):
        c_budget, v_budget = _make_campaign(
            restaurant, customer, code="BUD15", budget="15.00", benefit_value="10.00"
        )
        assert "promotion" in price_coupon("BUD15", lines, "ILS", customer, lock=True)
        _record_order(other, restaurant, c_budget, v_budget, discount="10.00")
        assert price_coupon("BUD15", lines, "ILS", customer)["coupon_error"] == "usage"

        c_max, v_max = _make_campaign(
            restaurant, customer, code="MAX1", max_uses=1, benefit_value="10.00"
        )
        _record_order(other, restaurant, c_max, v_max, discount="10.00", status="submitted")
        assert price_coupon("MAX1", lines, "ILS", customer)["coupon_error"] == "usage"

        c_acct, v_acct = _make_campaign(
            restaurant, customer, code="ONCE", per_account_limit=1, benefit_value="10.00"
        )
        _record_order(customer, restaurant, c_acct, v_acct, discount="10.00")
        assert price_coupon("ONCE", lines, "ILS", customer)["coupon_error"] == "usage"
        assert "promotion" in price_coupon("ONCE", lines, "ILS", other)


def test_review_quote_detects_expiry_pause_version_and_quantity_drop(devices, checkout):
    web, _ = devices
    reference, item, _, customer = checkout
    restaurant = item.section.restaurant

    with override_settings(PROMOTIONS_ENABLED=True):
        campaign, version = _make_campaign(
            restaurant,
            customer,
            code="LIVE10",
            active_until=timezone.now() + timedelta(minutes=2),
            min_spend="40.00",
            benefit_value="10.00",
        )
        initial = post(web, QUOTE, **reference, coupon_code="LIVE10").json()
        token = initial["quote_id"]

        # Unchanged coupon passes review without leaking promotion
        reviewed = post(web, REVIEW, quote_id=token)
        assert reviewed.status_code == 200
        assert reviewed.json()["reviewed"] is True
        assert "promotion" not in reviewed.json()
        _, rev_terms, _, _ = signing.loads(reviewed.json()["quote_id"], salt=SALT)
        assert rev_terms["promotion"]["version_id"] == str(version.pk)

        # Expiry between quote and review -> 409 quote_stale promotion_changed + replacement
        future_expiry = version.active_until + timedelta(seconds=1)
        with patch("apps.promotions.pricing.timezone.now", return_value=future_expiry):
            expired = post(web, REVIEW, quote_id=token)
        assert expired.status_code == 409
        exp_body = expired.json()
        assert exp_body["error"] == "quote_stale"
        assert exp_body["reasons"] == ["promotion_changed"]
        assert exp_body["replacement"]["reviewed"] is False
        assert exp_body["replacement"]["coupon_error"] == "time"
        assert exp_body["replacement"]["discount"] == "0.00"
        assert exp_body["replacement"]["total"] == "55.00"
        assert "promotion" not in exp_body["replacement"]
        assert web.get(CART).json()["revision"] == 1

        # Pause between quote and review -> 409 promotion_changed
        Campaign.objects.filter(pk=campaign.pk).update(status=Campaign.Status.PAUSED)
        paused = post(web, REVIEW, quote_id=token)
        assert paused.status_code == 409
        assert paused.json()["reasons"] == ["promotion_changed"]
        assert paused.json()["replacement"]["coupon_error"] == "disabled"
        Campaign.objects.filter(pk=campaign.pk).update(status=Campaign.Status.APPROVED)

        # Funding version change (same discount!) -> 409 promotion_changed
        v2 = CampaignVersion.objects.create(
            campaign=campaign,
            number=2,
            status=CampaignVersion.Status.APPROVED,
            title_en="Offer v2",
            title_ar="عرض",
            terms_en="Terms",
            terms_ar="شروط",
            active_from=version.active_from,
            active_until=version.active_until,
            min_spend=version.min_spend,
            currency=version.currency,
            benefit_type=version.benefit_type,
            benefit_value=version.benefit_value,
            benefit_cap=version.benefit_cap,
            budget=version.budget,
            platform_funding_percent=Decimal("70.00"),
            restaurant_funding_percent=Decimal("30.00"),
        )
        Campaign.objects.filter(pk=campaign.pk).update(active_version=v2)
        ver_stale = post(web, REVIEW, quote_id=token)
        assert ver_stale.status_code == 409
        assert ver_stale.json()["reasons"] == ["promotion_changed"]
        _, repl_terms, _, _ = signing.loads(ver_stale.json()["replacement"]["quote_id"], salt=SALT)
        assert repl_terms["promotion"]["version_id"] == str(v2.pk)
        assert repl_terms["promotion"]["platform_percent"] == "70.00"

        # Quantity change below threshold on requote -> minimum error + promotion_changed
        MenuItem.objects.filter(pk=item.pk).update(price_amount=Decimal("25.00"))
        below = post(web, QUOTE, **reference, previous_quote_id=token, coupon_code="LIVE10").json()
        assert below["coupon_error"] == "minimum"
        assert below["discount"] == "0.00"
        assert "promotion_changed" in below["reasons"]
