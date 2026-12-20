"""Public localized coupon and banner discovery endpoints."""

from datetime import UTC
from decimal import Decimal

from django.db.models import Prefetch
from django.urls import path
from django.utils import timezone
from rest_framework.response import Response

from apps.catalog.selectors.restaurants import published_items, visible_restaurants
from apps.catalog.views.catalog import CatalogView

from .banner_models import Banner
from .banners import banner_console
from .eligibility import live_campaigns
from .models import CampaignVersion

LOCALES = ("en", "ar")


def _locale(request):
    raw = request.query_params.get("locale", "en")
    return raw if raw in LOCALES else None


def _fmt_number(value: Decimal) -> str:
    text = format(value.normalize(), "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def _fmt_benefit(version: CampaignVersion, locale: str) -> str:
    if version.benefit_type == CampaignVersion.BenefitType.PERCENTAGE:
        pct = _fmt_number(version.benefit_value)
        if locale == "ar":
            base = f"خصم {pct}%"
            if version.benefit_cap is not None:
                return f"{base} (بحد أقصى {version.benefit_cap:.2f} {version.currency})"
            return base
        base = f"{pct}% off"
        if version.benefit_cap is not None:
            return f"{base} (up to {version.benefit_cap:.2f} {version.currency})"
        return base
    if locale == "ar":
        return f"خصم {version.benefit_value:.2f} {version.currency}"
    return f"{version.benefit_value:.2f} {version.currency} off"


def _fmt_usage(version: CampaignVersion, locale: str) -> str:
    parts = []
    if version.max_uses is not None:
        parts.append(
            f"حتى {version.max_uses} استخدام إجمالاً"
            if locale == "ar"
            else f"Up to {version.max_uses} uses total"
        )
    if version.per_account_limit is not None:
        parts.append(
            f"{version.per_account_limit} لكل حساب"
            if locale == "ar"
            else f"{version.per_account_limit} per account"
        )
    if not parts:
        return "استخدام غير محدود" if locale == "ar" else "Unlimited uses"
    return ("، " if locale == "ar" else ", ").join(parts)


def _serialize_coupon(campaign, version, locale: str, visible_rest_ids, visible_item_ids):
    all_restaurants = list(version.eligible_restaurants.all())
    if all_restaurants:
        live_restaurants = [r for r in all_restaurants if r.pk in visible_rest_ids]
    elif campaign.restaurant_id in visible_rest_ids:
        live_restaurants = [campaign.restaurant]
    else:
        return None
    if not live_restaurants:
        return None

    allowed_rest_ids = {r.pk for r in live_restaurants}
    all_items = list(version.eligible_items.all())
    if all_items:
        live_items = [
            item
            for item in all_items
            if item.pk in visible_item_ids and item.section.restaurant_id in allowed_rest_ids
        ]
        if not live_items:
            return None
        target_names = [item.name_ar if locale == "ar" else item.name_en for item in live_items]
    else:
        target_names = [r.name_ar if locale == "ar" else r.name_en for r in live_restaurants]

    sep = "، " if locale == "ar" else ", "
    return {
        "code": campaign.code,
        "title": version.title_ar if locale == "ar" else version.title_en,
        "terms": version.terms_ar if locale == "ar" else version.terms_en,
        "benefit": _fmt_benefit(version, locale),
        "targets": sep.join(target_names),
        "minimum_spend": format(version.min_spend, ".2f"),
        "currency": version.currency,
        "usage": _fmt_usage(version, locale),
        "expires_at": version.active_until.astimezone(UTC).isoformat(),
    }


def _banner_allowed(banner, visible_rest_ids, visible_item_ids):
    if banner.restaurant_id not in visible_rest_ids:
        return False
    version = banner.campaign.active_version
    if version is None:
        return False
    eligible_rest_ids = {r.pk for r in version.eligible_restaurants.all()}
    if eligible_rest_ids:
        if banner.restaurant_id not in eligible_rest_ids:
            return False
    elif banner.restaurant_id != banner.campaign.restaurant_id:
        return False
    if banner.item_id is not None:
        if banner.item_id not in visible_item_ids:
            return False
        if banner.item.section.restaurant_id != banner.restaurant_id:
            return False
        eligible_item_ids = {i.pk for i in version.eligible_items.all()}
        if eligible_item_ids and banner.item_id not in eligible_item_ids:
            return False
    else:
        eligible_items = list(version.eligible_items.all())
        if eligible_items and not any(
            i.pk in visible_item_ids and i.section.restaurant_id == banner.restaurant_id
            for i in eligible_items
        ):
            return False
    return True


def _serialize_banner(banner, locale: str):
    return {
        "id": banner.pk,
        "title": banner.title_ar if locale == "ar" else banner.title_en,
        "image_url": banner.image_url_ar if locale == "ar" else banner.image_url_en,
        "restaurant_id": str(banner.restaurant_id),
        "restaurant_slug": banner.restaurant.slug,
        "item_id": str(banner.item_id) if banner.item_id is not None else None,
    }


class CouponList(CatalogView):
    def get(self, request):
        locale = _locale(request)
        if locale is None:
            return self.error(400, "invalid_locale")
        now = timezone.now()
        campaigns = (
            live_campaigns(at=now)
            .select_related("restaurant", "active_version")
            .prefetch_related(
                Prefetch("active_version__eligible_restaurants"),
                Prefetch("active_version__eligible_items__section"),
            )
            .order_by("active_version__active_until", "code")
        )
        visible_rest_ids = set(visible_restaurants().values_list("pk", flat=True))
        visible_item_ids = set(published_items().values_list("pk", flat=True))
        coupons = []
        for campaign in campaigns:
            payload = _serialize_coupon(
                campaign, campaign.active_version, locale, visible_rest_ids, visible_item_ids
            )
            if payload is not None:
                coupons.append(payload)
        return Response({"coupons": coupons})


def _live_banners(now):
    return (
        Banner.objects.filter(
            is_active=True,
            starts_at__lte=now,
            ends_at__gt=now,
            campaign__in=live_campaigns(at=now),
            restaurant__in=visible_restaurants(),
        )
        .select_related("restaurant", "campaign", "campaign__active_version", "item__section")
        .prefetch_related(
            "campaign__active_version__eligible_restaurants",
            "campaign__active_version__eligible_items__section",
        )
        .order_by("sort_order", "id")
    )


class BannerList(CatalogView):
    def get(self, request):
        locale = _locale(request)
        if locale is None:
            return self.error(400, "invalid_locale")
        now = timezone.now()
        visible_rest_ids = set(visible_restaurants().values_list("pk", flat=True))
        visible_item_ids = set(published_items().values_list("pk", flat=True))
        banners = [
            _serialize_banner(banner, locale)
            for banner in _live_banners(now)
            if _banner_allowed(banner, visible_rest_ids, visible_item_ids)
        ]
        return Response({"banners": banners})


class BannerDetail(CatalogView):
    def get(self, request, banner_id):
        locale = _locale(request)
        if locale is None:
            return self.error(400, "invalid_locale")
        now = timezone.now()
        banner = _live_banners(now).filter(pk=banner_id).first()
        if banner is None:
            return self.error(404, "banner_not_found")
        if (
            not live_campaigns(restaurant=banner.restaurant_id, item=banner.item_id, at=now)
            .filter(pk=banner.campaign_id)
            .exists()
        ):
            return self.error(404, "banner_not_found")
        visible_rest_ids = set(visible_restaurants().values_list("pk", flat=True))
        visible_item_ids = set(published_items().values_list("pk", flat=True))
        if not _banner_allowed(banner, visible_rest_ids, visible_item_ids):
            return self.error(404, "banner_not_found")
        return Response(_serialize_banner(banner, locale))


urlpatterns = [
    path("promotions/coupons", CouponList.as_view(), name="listCoupons"),
    path("promotions/banners", BannerList.as_view(), name="listBanners"),
    path("promotions/banners/<int:banner_id>", BannerDetail.as_view(), name="bannerDetail"),
    path("staff/console/banners", banner_console, name="bannerConsole"),
]
