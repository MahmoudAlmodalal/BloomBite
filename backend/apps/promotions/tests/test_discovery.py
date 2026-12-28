"""Public coupon/banner discovery and staff banner dashboard HTTP tests."""

from datetime import UTC, timedelta
from decimal import Decimal

import pytest
from django.test import Client, override_settings
from django.utils import timezone

from apps.catalog.models import MenuItem, MenuSection, Restaurant
from apps.promotions.models import Campaign, CampaignVersion

from .support import make_user

pytestmark = pytest.mark.django_db


def _visible_restaurant(slug, *, name_en="Olive Kitchen", name_ar="مطبخ الزيتون", **kwargs):
    defaults = {
        "slug": slug,
        "name_en": name_en,
        "name_ar": name_ar,
        "description_en": "Fresh food",
        "description_ar": "طعام طازج",
        "is_visible": True,
        "suspended": False,
    }
    defaults.update(kwargs)
    return Restaurant.objects.create(**defaults)


def _visible_item(
    restaurant, *, name_en="Falafel", name_ar="فلافل", is_visible=True, section_visible=True
):
    section = MenuSection.objects.create(
        restaurant=restaurant,
        name_en="Mains",
        name_ar="الأطباق الرئيسية",
        is_visible=section_visible,
        sort_order=1,
    )
    return MenuItem.objects.create(
        section=section,
        name_en=name_en,
        name_ar=name_ar,
        description_en="Crispy falafel",
        description_ar="فلافل مقرمشة",
        price_amount="15.00",
        currency="ILS",
        is_visible=is_visible,
    )


def _make_campaign(
    restaurant,
    creator,
    *,
    code="SAVE10",
    campaign_status=Campaign.Status.APPROVED,
    version_status=CampaignVersion.Status.APPROVED,
    active_from=None,
    active_until=None,
    benefit_type=CampaignVersion.BenefitType.FIXED,
    benefit_value="10.00",
    benefit_cap=None,
    min_spend="50.00",
    currency="ILS",
    max_uses=100,
    per_account_limit=2,
    title_en="Welcome offer",
    title_ar="عرض ترحيبي",
    terms_en="Save 10 on orders over 50",
    terms_ar="وفر ١٠ على الطلبات فوق ٥٠",
    eligible_restaurants=(),
    eligible_items=(),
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
        title_en=title_en,
        title_ar=title_ar,
        terms_en=terms_en,
        terms_ar=terms_ar,
        active_from=active_from or (now - timedelta(hours=1)),
        active_until=active_until or (now + timedelta(days=5)),
        min_spend=Decimal(min_spend),
        currency=currency,
        benefit_type=benefit_type,
        benefit_value=Decimal(benefit_value),
        benefit_cap=Decimal(benefit_cap) if benefit_cap is not None else None,
        budget=Decimal("500.00"),
        max_uses=max_uses,
        per_account_limit=per_account_limit,
        platform_funding_percent=Decimal("40.00"),
        restaurant_funding_percent=Decimal("60.00"),
    )
    if eligible_restaurants:
        version.eligible_restaurants.set(eligible_restaurants)
    if eligible_items:
        version.eligible_items.set(eligible_items)
    if version_status == CampaignVersion.Status.APPROVED:
        campaign.active_version = version
        campaign.save(update_fields=["active_version"])
    return campaign, version


def test_coupons_lists_localized_live_offers_and_filters_hidden_or_inactive():
    creator = make_user("creator@example.test")
    visible = _visible_restaurant("olive-kitchen")
    hidden = _visible_restaurant("hidden-kitchen", is_visible=False)
    suspended = _visible_restaurant("paused-kitchen", suspended=True)
    visible_dish = _visible_item(visible, name_en="Shawarma", name_ar="شاورما")
    hidden_dish = _visible_item(visible, name_en="Secret Dish", name_ar="طبق سري", is_visible=False)
    now = timezone.now()
    expires = (now + timedelta(days=3)).replace(microsecond=0)

    _make_campaign(
        visible,
        creator,
        code="LIVEPCT",
        benefit_type=CampaignVersion.BenefitType.PERCENTAGE,
        benefit_value="15.00",
        benefit_cap="25.00",
        active_until=expires,
        eligible_items=[visible_dish, hidden_dish],
    )
    _make_campaign(
        visible,
        creator,
        code="DRAFT1",
        campaign_status=Campaign.Status.DRAFT,
        version_status=CampaignVersion.Status.DRAFT,
    )
    _make_campaign(visible, creator, code="PAUSED1", campaign_status=Campaign.Status.PAUSED)
    _make_campaign(
        visible,
        creator,
        code="EXPIRED1",
        active_from=now - timedelta(days=3),
        active_until=now - timedelta(minutes=1),
    )
    _make_campaign(hidden, creator, code="HIDDENREST")
    _make_campaign(suspended, creator, code="SUSPREST")
    _make_campaign(visible, creator, code="HIDDENITEM", eligible_items=[hidden_dish])

    with override_settings(PROMOTIONS_ENABLED=False):
        disabled = Client().get("/api/v1/promotions/coupons?locale=en")
        assert disabled.status_code == 200
        assert disabled.json() == {"coupons": []}

    with override_settings(PROMOTIONS_ENABLED=True):
        en_resp = Client().get("/api/v1/promotions/coupons?locale=en")
        assert en_resp.status_code == 200, en_resp.content
        assert en_resp["Cache-Control"] == "no-store"
        coupons = en_resp.json()["coupons"]
        assert len(coupons) == 1
        item = coupons[0]
        assert item["code"] == "LIVEPCT"
        assert item["title"] == "Welcome offer"
        assert item["terms"] == "Save 10 on orders over 50"
        assert "15%" in item["benefit"] and "25.00 ILS" in item["benefit"]
        assert "Shawarma" in item["targets"]
        assert "Secret Dish" not in item["targets"]
        assert item["minimum_spend"] == "50.00"
        assert item["currency"] == "ILS"
        assert "100" in item["usage"] and "2" in item["usage"]
        assert item["expires_at"] == expires.astimezone(UTC).isoformat()

        ar_resp = Client().get("/api/v1/promotions/coupons?locale=ar")
        assert ar_resp.status_code == 200
        ar_item = ar_resp.json()["coupons"][0]
        assert ar_item["title"] == "عرض ترحيبي"
        assert ar_item["terms"] == "وفر ١٠ على الطلبات فوق ٥٠"
        assert "15%" in ar_item["benefit"]
        assert "شاورما" in ar_item["targets"]
        assert "طبق سري" not in ar_item["targets"]
        assert "100" in ar_item["usage"] and "2" in ar_item["usage"]

        bad_locale = Client().get("/api/v1/promotions/coupons?locale=fr")
        assert bad_locale.status_code == 400


def _make_banner(
    campaign,
    restaurant,
    creator,
    *,
    item=None,
    title_en="Summer Feast",
    title_ar="وليمة الصيف",
    image_url_en="https://cdn.example.test/banner-en.png",
    image_url_ar="https://cdn.example.test/banner-ar.png",
    starts_at=None,
    ends_at=None,
    is_active=True,
    sort_order=0,
):
    from apps.promotions.banner_models import Banner

    now = timezone.now()
    return Banner.objects.create(
        campaign=campaign,
        restaurant=restaurant,
        item=item,
        title_en=title_en,
        title_ar=title_ar,
        image_url_en=image_url_en,
        image_url_ar=image_url_ar,
        starts_at=starts_at or (now - timedelta(hours=1)),
        ends_at=ends_at or (now + timedelta(days=2)),
        is_active=is_active,
        sort_order=sort_order,
        created_by=creator,
    )


def test_banners_list_and_detail_revalidate_visibility_and_locale():
    creator = make_user("banner-creator@example.test")
    visible = _visible_restaurant("cedar-grill")
    hidden = _visible_restaurant("secret-grill", is_visible=False)
    suspended = _visible_restaurant("suspended-grill", suspended=True)
    dish = _visible_item(visible, name_en="Kebab", name_ar="كباب")
    hidden_dish = _visible_item(
        visible, name_en="Hidden Kebab", name_ar="كباب مخفي", is_visible=False
    )
    now = timezone.now()

    live_campaign, _ = _make_campaign(visible, creator, code="BANNER1")
    paused_campaign, _ = _make_campaign(
        visible, creator, code="BANNER_PAUSED", campaign_status=Campaign.Status.PAUSED
    )
    hidden_campaign, _ = _make_campaign(hidden, creator, code="BANNER_HIDDEN")
    suspended_campaign, _ = _make_campaign(suspended, creator, code="BANNER_SUSP")

    live_item_banner = _make_banner(live_campaign, visible, creator, item=dish, sort_order=1)
    live_rest_banner = _make_banner(
        live_campaign,
        visible,
        creator,
        item=None,
        title_en="Grill Deals",
        title_ar="عروض المشاوي",
        sort_order=2,
    )
    inactive_banner = _make_banner(live_campaign, visible, creator, is_active=False)
    expired_banner = _make_banner(
        live_campaign,
        visible,
        creator,
        starts_at=now - timedelta(days=2),
        ends_at=now - timedelta(minutes=5),
    )
    future_banner = _make_banner(
        live_campaign,
        visible,
        creator,
        starts_at=now + timedelta(hours=2),
        ends_at=now + timedelta(days=2),
    )
    paused_camp_banner = _make_banner(paused_campaign, visible, creator)
    hidden_rest_banner = _make_banner(hidden_campaign, hidden, creator)
    suspended_rest_banner = _make_banner(suspended_campaign, suspended, creator)
    hidden_item_banner = _make_banner(live_campaign, visible, creator, item=hidden_dish)

    with override_settings(PROMOTIONS_ENABLED=False):
        assert Client().get("/api/v1/promotions/banners?locale=en").json() == {"banners": []}
        assert (
            Client().get(f"/api/v1/promotions/banners/{live_item_banner.pk}?locale=en").status_code
            == 404
        )

    with override_settings(PROMOTIONS_ENABLED=True):
        en_resp = Client().get("/api/v1/promotions/banners?locale=en")
        assert en_resp.status_code == 200
        assert en_resp["Cache-Control"] == "no-store"
        assert en_resp.json() == {
            "banners": [
                {
                    "id": live_item_banner.pk,
                    "title": "Summer Feast",
                    "image_url": "https://cdn.example.test/banner-en.png",
                    "restaurant_id": str(visible.pk),
                    "restaurant_slug": visible.slug,
                    "item_id": str(dish.pk),
                },
                {
                    "id": live_rest_banner.pk,
                    "title": "Grill Deals",
                    "image_url": "https://cdn.example.test/banner-en.png",
                    "restaurant_id": str(visible.pk),
                    "restaurant_slug": visible.slug,
                    "item_id": None,
                },
            ]
        }

        ar_detail = Client().get(f"/api/v1/promotions/banners/{live_item_banner.pk}?locale=ar")
        assert ar_detail.status_code == 200
        assert ar_detail.json() == {
            "id": live_item_banner.pk,
            "title": "وليمة الصيف",
            "image_url": "https://cdn.example.test/banner-ar.png",
            "restaurant_id": str(visible.pk),
            "restaurant_slug": visible.slug,
            "item_id": str(dish.pk),
        }

        for withdrawn in (
            inactive_banner,
            expired_banner,
            future_banner,
            paused_camp_banner,
            hidden_rest_banner,
            suspended_rest_banner,
            hidden_item_banner,
        ):
            assert (
                Client().get(f"/api/v1/promotions/banners/{withdrawn.pk}?locale=en").status_code
                == 404
            )

        assert Client().get("/api/v1/promotions/banners?locale=fr").status_code == 400

        # Revalidation hides a previously visible banner if its item is withdrawn.
        dish.is_visible = False
        dish.save(update_fields=["is_visible"])
        assert (
            Client().get(f"/api/v1/promotions/banners/{live_item_banner.pk}?locale=en").status_code
            == 404
        )
        assert [
            b["id"] for b in Client().get("/api/v1/promotions/banners?locale=en").json()["banners"]
        ] == [live_rest_banner.pk]


@pytest.mark.django_db(transaction=True)
def test_staff_banner_console_auth_validation_preview_and_toggle():
    from apps.promotions.banner_models import Banner

    from .support import login, reviewer_client

    creator = make_user("staff-banner-creator@example.test")
    visible = _visible_restaurant("harbor-cafe", name_en="Harbor Cafe", name_ar="مقهى الميناء")
    other = _visible_restaurant("other-cafe", name_en="Other Cafe", name_ar="مقهى آخر")
    hidden = _visible_restaurant("hidden-cafe", is_visible=False)
    dish = _visible_item(visible, name_en="Latte", name_ar="لاتيه")
    hidden_dish = _visible_item(visible, name_en="Hidden Tea", name_ar="شاي مخفي", is_visible=False)
    other_dish = _visible_item(other, name_en="Mocha", name_ar="موكا")
    now = timezone.now()

    approved, _ = _make_campaign(
        visible, creator, code="HARBOR10", eligible_items=[dish, hidden_dish]
    )
    paused, _ = _make_campaign(
        visible, creator, code="HARBOR_PAUSED", campaign_status=Campaign.Status.PAUSED
    )

    console_url = "/api/v1/staff/console/banners"

    with override_settings(PROMOTIONS_ENABLED=True):
        # Unauthenticated rejected.
        assert Client().get(console_url).status_code == 401

        # Customer rejected.
        customer = make_user("cust-banner@example.test")
        cust_grant = customer.grants.create(role="customer")
        cust_client = Client()
        login(cust_client, customer.email)
        assert cust_client.get(console_url, {"grant_id": cust_grant.pk}).status_code == 403

        # Platform reviewer without operations scope rejected.
        no_ops, _, no_ops_grant = reviewer_client(email="no-ops@example.test", can_manage=False)
        assert no_ops.get(console_url, {"grant_id": no_ops_grant.pk}).status_code == 403

        # Authorized operations staff.
        staff, _, grant = reviewer_client(email="ops-banner@example.test", can_manage=True)
        # Missing grant_id rejected by require_scope.
        assert staff.get(console_url).status_code == 403

        page = staff.get(console_url, {"grant_id": grant.pk})
        assert page.status_code == 302
        assert page["Location"] == "/admin/banners"
        assert "no-store" in page["Cache-Control"]

        base = {
            "grant_id": grant.pk,
            "action": "create",
            "campaign_id": str(approved.pk),
            "restaurant_id": str(visible.pk),
            "item_id": str(dish.pk),
            "title_en": "Morning Latte",
            "title_ar": "لاتيه الصباح",
            "image_url_en": "https://cdn.example.test/latte-en.jpg",
            "image_url_ar": "https://cdn.example.test/latte-ar.jpg",
            "starts_at": (now - timedelta(minutes=10)).isoformat(),
            "ends_at": (now + timedelta(days=1)).isoformat(),
            "sort_order": "3",
            "is_active": "on",
        }

        retired = staff.post(console_url, base)
        assert retired.status_code == 410
        assert retired.json() == {"error": "legacy_html_retired"}
        assert "no-store" in retired["Cache-Control"]
        assert Banner.objects.count() == 0

        # JSON banner board API preserves validation, creation, and toggle behavior.
        board_url = "/api/v1/staff/banners"
        json_base = {**base, "is_active": True}

        invalid_cases = [
            {**json_base, "image_url_en": "http://cdn.example.test/insecure.jpg"},
            {**json_base, "campaign_id": str(paused.pk)},
            {**json_base, "restaurant_id": str(hidden.pk), "item_id": ""},
            {**json_base, "item_id": str(hidden_dish.pk)},
            {**json_base, "item_id": str(other_dish.pk)},
            {
                **json_base,
                "starts_at": (now + timedelta(days=2)).isoformat(),
                "ends_at": (now + timedelta(days=1)).isoformat(),
            },
        ]
        for payload in invalid_cases:
            resp = staff.post(board_url, payload, content_type="application/json")
            assert resp.status_code == 400, payload
        assert Banner.objects.count() == 0

        created = staff.post(board_url, json_base, content_type="application/json")
        assert created.status_code == 200, created.content
        banner = Banner.objects.get()
        assert banner.item_id == dish.pk
        assert banner.is_active is True

        public = Client().get("/api/v1/promotions/banners?locale=en").json()["banners"]
        assert [b["id"] for b in public] == [banner.pk]

        # Pause banner removes it from public endpoint.
        toggled = staff.post(
            board_url,
            {
                "grant_id": grant.pk,
                "action": "toggle",
                "banner_id": str(banner.pk),
                "updated_at": created.json()["banners"][0]["updated_at"],
            },
            content_type="application/json",
        )
        assert toggled.status_code == 200
        banner.refresh_from_db()
        assert banner.is_active is False
        assert Client().get("/api/v1/promotions/banners?locale=en").json()["banners"] == []
