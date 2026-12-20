"""Restaurant-owner promotion drafting and submission API."""

from datetime import UTC
from uuid import UUID

from django.db import transaction
from django.http import JsonResponse

from apps.accounts.core import endpoint, error, require_scope

from .models import Campaign
from .services import (
    PromotionError,
    create_campaign,
    save_draft,
    submit_campaign,
)

TERM_KEYS = {
    "code",
    "title_en",
    "title_ar",
    "terms_en",
    "terms_ar",
    "active_from",
    "active_until",
    "min_spend",
    "currency",
    "benefit_type",
    "benefit_value",
    "benefit_cap",
    "budget",
    "max_uses",
    "per_account_limit",
    "platform_funding_percent",
    "restaurant_funding_percent",
    "eligible_restaurant_ids",
    "eligible_item_ids",
}


def _parse_revision(raw):
    if isinstance(raw, bool):
        return None
    if isinstance(raw, int):
        return raw if 0 < raw < 2**63 else None
    if isinstance(raw, str) and raw.isascii() and raw.isdigit():
        value = int(raw)
        return value if 0 < value < 2**63 else None
    return None


def _parse_uuid(raw):
    if not isinstance(raw, str):
        return None
    try:
        return UUID(raw)
    except ValueError:
        return None


def _version_json(version):
    return {
        "id": str(version.pk),
        "number": version.number,
        "status": version.status,
        "title_en": version.title_en,
        "title_ar": version.title_ar,
        "terms_en": version.terms_en,
        "terms_ar": version.terms_ar,
        "active_from": version.active_from.astimezone(UTC).isoformat(),
        "active_until": version.active_until.astimezone(UTC).isoformat(),
        "min_spend": str(version.min_spend),
        "currency": version.currency,
        "benefit_type": version.benefit_type,
        "benefit_value": str(version.benefit_value),
        "benefit_cap": str(version.benefit_cap) if version.benefit_cap is not None else None,
        "budget": str(version.budget),
        "max_uses": version.max_uses,
        "per_account_limit": version.per_account_limit,
        "platform_funding_percent": str(version.platform_funding_percent),
        "restaurant_funding_percent": str(version.restaurant_funding_percent),
        "eligible_restaurant_ids": sorted(
            str(pk) for pk in version.eligible_restaurants.values_list("pk", flat=True)
        ),
        "eligible_item_ids": sorted(
            str(pk) for pk in version.eligible_items.values_list("pk", flat=True)
        ),
    }


def _campaign_json(campaign):
    versions = sorted(campaign.versions.all(), key=lambda item: item.number)
    latest = versions[-1] if versions else None
    return {
        "id": str(campaign.pk),
        "code": campaign.code,
        "status": campaign.status,
        "revision": campaign.revision,
        "restaurant_id": str(campaign.restaurant_id),
        "active_version_id": (
            str(campaign.active_version_id) if campaign.active_version_id else None
        ),
        "decision_reason": campaign.decision_reason,
        "version": _version_json(latest) if latest else None,
        "versions": [_version_json(version) for version in versions],
    }


def _load(restaurant, campaign_id, *, lock=False):
    pk = _parse_uuid(campaign_id)
    if pk is None:
        return None
    rows = Campaign.objects.filter(pk=pk, restaurant=restaurant)
    if lock:
        rows = rows.select_for_update()
    return rows.first()


def _serialized(campaign_id):
    campaign = (
        Campaign.objects.prefetch_related(
            "versions__eligible_restaurants", "versions__eligible_items"
        )
        .filter(pk=campaign_id)
        .first()
    )
    return _campaign_json(campaign)


@endpoint(method=("GET", "POST"), access="restaurant")
@transaction.atomic
def campaigns(request):
    denied = require_scope(request, "owner")
    if denied is not None:
        return denied
    restaurant = request.login_session.grant.restaurant
    if request.method == "GET":
        if request.GET and set(request.GET) != {"grant_id"}:
            return error("invalid")
        rows = (
            Campaign.objects.filter(restaurant=restaurant)
            .prefetch_related("versions__eligible_restaurants", "versions__eligible_items")
            .order_by("-updated_at", "-id")
        )
        return JsonResponse({"campaigns": [_campaign_json(campaign) for campaign in rows]})

    data = request.data
    action = data.get("action")
    if action == "create":
        if set(data) != {"grant_id", "action"} | TERM_KEYS:
            return error("invalid")
        with transaction.atomic():
            try:
                campaign = create_campaign(request.identity, restaurant, data)
            except PromotionError as exc:
                return error(exc.code, exc.status)
            return JsonResponse(_serialized(campaign.pk))
    if action == "save":
        if set(data) != {"grant_id", "action", "campaign_id", "revision"} | TERM_KEYS:
            return error("invalid")
        revision = _parse_revision(data.get("revision"))
        with transaction.atomic():
            campaign = _load(restaurant, data.get("campaign_id"), lock=True)
            if campaign is None:
                return error("not_found", 404)
            try:
                save_draft(request.identity, campaign, data, revision)
            except PromotionError as exc:
                return error(exc.code, exc.status)
            return JsonResponse(_serialized(campaign.pk))
    if action == "submit":
        if set(data) != {"grant_id", "action", "campaign_id", "revision"}:
            return error("invalid")
        revision = _parse_revision(data.get("revision"))
        with transaction.atomic():
            campaign = _load(restaurant, data.get("campaign_id"), lock=True)
            if campaign is None:
                return error("not_found", 404)
            try:
                submit_campaign(request.identity, campaign, revision)
            except PromotionError as exc:
                return error(exc.code, exc.status)
            return JsonResponse(_serialized(campaign.pk))
    return error("invalid")
