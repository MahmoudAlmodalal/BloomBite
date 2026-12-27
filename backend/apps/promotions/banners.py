"""Platform operations console for scheduling bilingual promotional banners."""

from uuid import UUID

from django.core.exceptions import ValidationError
from django.db import transaction
from django.http import JsonResponse
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.accounts.console import render_console
from apps.accounts.core import endpoint, error, require_scope
from apps.accounts.rollout import maybe_redirect_console
from apps.catalog.selectors.restaurants import published_items, visible_restaurants
from apps.catalog.validators.catalog import validate_media_url

from .banner_models import Banner
from .models import Campaign, CampaignVersion

MAX_SORT_ORDER = 2**31 - 1

ERRORS = {
    "invalid_banner": (
        "Check the banner fields, approved campaign, schedule and HTTPS media links.",
        "تحقق من حقول البنر والحملة المعتمدة والجدول الزمني وروابط الوسائط الآمنة.",
    ),
    "invalid_campaign": (
        "Choose an approved campaign with active terms.",
        "اختر حملة معتمدة ذات شروط نشطة.",
    ),
    "invalid_media": (
        "Enter valid HTTPS media URLs without credentials for both languages.",
        "أدخل روابط وسائط HTTPS صالحة بدون بيانات اعتماد لكلتا اللغتين.",
    ),
    "invalid_window": (
        "Enter timezone-aware start and end dates with end after start.",
        "أدخل تاريخي بداية ونهاية مع المنطقة الزمنية بحيث يكون النهاية بعد البداية.",
    ),
    "invalid_destination": (
        "Choose a visible restaurant and optional visible item eligible for the campaign.",
        "اختر مطعمًا ظاهرًا وصنفًا ظاهرًا اختياريًا مؤهلاً للحملة.",
    ),
    "not_found": (
        "Banner not found.",
        "لم يتم العثور على البنر.",
    ),
}


class _BannerError(Exception):
    def __init__(self, code, status=400):
        self.code = code
        self.status = status
        super().__init__(code)


def _uuid(raw):
    if not isinstance(raw, str):
        return None
    try:
        return UUID(raw.strip())
    except ValueError:
        return None


def _text(data, key, max_length=120):
    raw = data.get(key)
    if not isinstance(raw, str):
        raise _BannerError("invalid_banner")
    value = raw.strip()
    if not value or len(value) > max_length:
        raise _BannerError("invalid_banner")
    return value


def _media_url(data, key):
    raw = data.get(key)
    if not isinstance(raw, str):
        raise _BannerError("invalid_media")
    value = raw.strip()
    if not value or len(value) > 2048:
        raise _BannerError("invalid_media")
    try:
        validate_media_url(value)
    except ValidationError:
        raise _BannerError("invalid_media") from None
    return value


def _window(data):
    starts_raw = data.get("starts_at")
    ends_raw = data.get("ends_at")
    if not isinstance(starts_raw, str) or not isinstance(ends_raw, str):
        raise _BannerError("invalid_window")
    try:
        starts_at = parse_datetime(starts_raw.strip())
        ends_at = parse_datetime(ends_raw.strip())
    except (ValueError, OverflowError):
        raise _BannerError("invalid_window") from None
    if (
        starts_at is None
        or ends_at is None
        or timezone.is_naive(starts_at)
        or timezone.is_naive(ends_at)
        or ends_at <= starts_at
    ):
        raise _BannerError("invalid_window")
    return starts_at, ends_at


def _sort_order(data):
    raw = data.get("sort_order", "0")
    if raw is None or raw == "":
        return 0
    if isinstance(raw, bool):
        raise _BannerError("invalid_banner")
    if isinstance(raw, int):
        value = raw
    elif (
        isinstance(raw, str)
        and len(raw.strip()) <= 10
        and raw.strip().isascii()
        and raw.strip().isdigit()
    ):
        value = int(raw.strip())
    else:
        raise _BannerError("invalid_banner")
    if not 0 <= value <= MAX_SORT_ORDER:
        raise _BannerError("invalid_banner")
    return value


def _active_flag(data):
    raw = data.get("is_active", False)
    if isinstance(raw, bool):
        return raw
    return str(raw).strip().lower() in ("on", "true", "1")


def _validate_payload(data):
    campaign_pk = _uuid(data.get("campaign_id"))
    if campaign_pk is None:
        raise _BannerError("invalid_campaign")
    campaign = (
        Campaign.objects.select_related("active_version")
        .prefetch_related(
            "active_version__eligible_restaurants",
            "active_version__eligible_items",
        )
        .filter(
            pk=campaign_pk,
            status=Campaign.Status.APPROVED,
            active_version__isnull=False,
            active_version__status=CampaignVersion.Status.APPROVED,
        )
        .first()
    )
    if campaign is None:
        raise _BannerError("invalid_campaign")

    restaurant_pk = _uuid(data.get("restaurant_id"))
    if restaurant_pk is None:
        raise _BannerError("invalid_destination")
    restaurant = visible_restaurants().filter(pk=restaurant_pk).first()
    if restaurant is None:
        raise _BannerError("invalid_destination")

    version = campaign.active_version
    eligible_rest_ids = {r.pk for r in version.eligible_restaurants.all()}
    if eligible_rest_ids:
        if restaurant.pk not in eligible_rest_ids:
            raise _BannerError("invalid_destination")
    elif restaurant.pk != campaign.restaurant_id:
        raise _BannerError("invalid_destination")

    raw_item = data.get("item_id", "")
    item = None
    if raw_item not in (None, ""):
        item_pk = _uuid(raw_item)
        if item_pk is None:
            raise _BannerError("invalid_destination")
        item = (
            published_items()
            .select_related("section")
            .filter(pk=item_pk, section__restaurant_id=restaurant.pk)
            .first()
        )
        if item is None:
            raise _BannerError("invalid_destination")
        eligible_item_ids = {i.pk for i in version.eligible_items.all()}
        if eligible_item_ids and item.pk not in eligible_item_ids:
            raise _BannerError("invalid_destination")

    starts_at, ends_at = _window(data)
    return {
        "campaign": campaign,
        "restaurant": restaurant,
        "item": item,
        "title_en": _text(data, "title_en"),
        "title_ar": _text(data, "title_ar"),
        "image_url_en": _media_url(data, "image_url_en"),
        "image_url_ar": _media_url(data, "image_url_ar"),
        "starts_at": starts_at,
        "ends_at": ends_at,
        "sort_order": _sort_order(data),
        "is_active": _active_flag(data),
    }


def _apply_banner_action(request, *, check_revision=False):
    data = request.data
    action = data.get("action")
    if action == "create":
        fields = _validate_payload(data)
        Banner.objects.create(created_by=request.identity, **fields)
        return "created"
    if action in ("update", "toggle"):
        raw_id = data.get("banner_id")
        if (
            not isinstance(raw_id, str)
            or len(raw_id) > 10
            or not raw_id.isascii()
            or not raw_id.isdigit()
        ):
            raise _BannerError("not_found", 404)
        banner = Banner.objects.select_for_update().filter(pk=int(raw_id)).first()
        if banner is None:
            raise _BannerError("not_found", 404)
        if check_revision and data.get("updated_at") != banner.updated_at.isoformat():
            raise _BannerError("stale_revision", 409)
        if action == "toggle":
            banner.is_active = not banner.is_active
            banner.save(update_fields=["is_active", "updated_at"])
            return "toggled"
        fields = _validate_payload(data)
        for key, value in fields.items():
            setattr(banner, key, value)
        banner.save()
        return "updated"
    raise _BannerError("invalid_banner")


@endpoint(method=("GET", "POST"), access="platform")
@transaction.atomic
def banner_console(request):
    if request.login_session.native:
        return error("forbidden", 403)
    denied = require_scope(request, "operations")
    if denied is not None:
        return denied

    redirect = maybe_redirect_console(request, "promotions", "/admin/banners")
    if redirect is not None:
        return redirect
    status_code = 200
    saved = None
    error_code = None
    if request.method == "POST":
        try:
            saved = _apply_banner_action(request)
        except _BannerError as exc:
            error_code = exc.code
            status_code = exc.status

    return _banner_response(request, saved, error_code, status_code)


@endpoint(method=("GET", "POST"), access="platform", json_csrf=True)
@transaction.atomic
def banner_board(request):
    if request.login_session.native:
        return error("forbidden", 403)
    denied = require_scope(request, "operations")
    if denied is not None:
        return denied
    if request.method == "POST":
        if request.content_type != "application/json" or request.GET:
            return error("invalid")
        try:
            _apply_banner_action(request, check_revision=True)
        except _BannerError as exc:
            return error(exc.code, exc.status)
    elif set(request.GET) != {"grant_id"}:
        return error("invalid")
    return _banner_response(request, as_json=True)


def _banner_response(request, saved=None, error_code=None, status_code=200, *, as_json=False):
    en = request.identity.language == "en"
    banners = list(
        Banner.objects.select_related("campaign", "restaurant", "item").order_by("sort_order", "id")
    )
    campaigns = list(
        Campaign.objects.filter(
            status=Campaign.Status.APPROVED,
            active_version__isnull=False,
            active_version__status=CampaignVersion.Status.APPROVED,
        )
        .select_related("restaurant", "active_version")
        .order_by("code")
    )
    restaurants = list(visible_restaurants().order_by("name_en", "id"))
    items = list(published_items().select_related("section__restaurant").order_by("name_en", "id"))
    if as_json:

        def label(row):
            return row.name_en if en else row.name_ar

        return JsonResponse(
            {
                "banners": [
                    {
                        "banner_id": str(b.pk),
                        "updated_at": b.updated_at.isoformat(),
                        "campaign_id": b.campaign_id,
                        "code": b.campaign.code,
                        "restaurant_id": b.restaurant_id,
                        "restaurant": label(b.restaurant),
                        "item_id": str(b.item_id) if b.item_id else "",
                        "item": label(b.item) if b.item else "",
                        "title_ar": b.title_ar,
                        "title_en": b.title_en,
                        "image_url_ar": b.image_url_ar,
                        "image_url_en": b.image_url_en,
                        "starts_at": b.starts_at.isoformat(),
                        "ends_at": b.ends_at.isoformat(),
                        "is_active": b.is_active,
                        "sort_order": b.sort_order,
                    }
                    for b in banners
                ],
                "restaurants": [{"id": r.pk, "label": label(r)} for r in restaurants],
                "campaigns": [
                    {"id": c.pk, "label": f"{c.code} · {label(c.restaurant)}"} for c in campaigns
                ],
                "items": [
                    {"id": i.pk, "label": f"{label(i.section.restaurant)} · {label(i)}"}
                    for i in items
                ],
            }
        )
    error_message = ERRORS[error_code][0 if en else 1] if error_code else None

    response = render_console(
        request,
        "promotions/banners.html",
        {
            "banners": banners,
            "campaigns": campaigns,
            "restaurants": restaurants,
            "items": items,
            "saved": saved,
            "error_message": error_message,
        },
        status=status_code,
    )
    # Allow previewing validated HTTPS banner media without relaxing scripts or frames.
    csp = response["Content-Security-Policy"]
    response["Content-Security-Policy"] = f"{csp}; img-src https:"
    return response
