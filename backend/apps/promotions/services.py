"""Promotion review state machine and configuration validation."""

import re
from decimal import Decimal, InvalidOperation
from uuid import UUID

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.accounts.models import Grant
from apps.catalog.models import MenuItem, Restaurant
from apps.catalog.validators.catalog import validate_currency

from .models import Campaign, CampaignEvent, CampaignVersion

CODE_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{2,39}")
MAX_MONEY = Decimal("9999999999.99")
CENT = Decimal("0.01")


class PromotionError(Exception):
    def __init__(self, code="invalid_promotion", status=400):
        self.code = code
        self.status = status
        super().__init__(code)


def _invalid():
    return PromotionError()


def _text(data, key, max_length):
    value = data.get(key)
    if not isinstance(value, str):
        raise _invalid()
    value = value.strip()
    if not value or len(value) > max_length:
        raise _invalid()
    return value


def _decimal(data, key, *, required=True):
    raw = data.get(key)
    if raw is None or raw == "":
        if required:
            raise _invalid()
        return None
    if isinstance(raw, bool) or not isinstance(raw, (str, int, float, Decimal)):
        raise _invalid()
    try:
        value = Decimal(str(raw))
    except (InvalidOperation, ValueError):
        raise _invalid() from None
    if not value.is_finite() or value.copy_abs() > MAX_MONEY:
        raise _invalid()
    try:
        if value != value.quantize(CENT):
            raise _invalid()
    except InvalidOperation:
        raise _invalid() from None
    return value


def _integer(data, key):
    raw = data.get(key)
    if raw is None or raw == "":
        return None
    if isinstance(raw, bool):
        raise _invalid()
    if isinstance(raw, int):
        value = raw
    elif isinstance(raw, str) and len(raw) <= 10 and raw.isascii() and raw.isdigit():
        value = int(raw)
    else:
        raise _invalid()
    if not 0 < value < 2**31:
        raise _invalid()
    return value


def _datetime(data, key):
    raw = data.get(key)
    if not isinstance(raw, str) or len(raw) > 40:
        raise _invalid()
    try:
        value = parse_datetime(raw)
    except (ValueError, OverflowError):
        raise _invalid() from None
    if value is None or timezone.is_naive(value):
        raise _invalid()
    return value


def _uuid_list(data, key):
    if hasattr(data, "getlist"):
        raw = data.getlist(key)
        if raw == [""]:
            raw = []
    else:
        raw = data.get(key, [])
    if raw is None:
        raw = []
    if not isinstance(raw, (list, tuple)):
        raise _invalid()
    result = []
    for value in raw:
        if not isinstance(value, str):
            raise _invalid()
        try:
            result.append(UUID(value))
        except ValueError:
            raise _invalid() from None
    if len(set(result)) != len(result):
        raise _invalid()
    return result


def _code(data):
    raw = data.get("code")
    if not isinstance(raw, str) or not CODE_PATTERN.fullmatch(raw):
        raise _invalid()
    return raw


def _funding_checks(platform, restaurant):
    if (
        platform is None
        or restaurant is None
        or platform < 0
        or restaurant < 0
        or platform > 100
        or restaurant > 100
        or platform + restaurant != 100
    ):
        raise _invalid()


def _benefit_checks(benefit_type, value, cap, budget):
    if benefit_type not in ("fixed", "percentage") or value is None or value <= 0:
        raise _invalid()
    if benefit_type == "fixed":
        if cap is not None and cap != 0:
            raise _invalid()
        if value > budget:
            raise _invalid()
    else:
        if value > 100 or cap is None or cap <= 0 or cap > budget:
            raise _invalid()


def _manages_all(actor, restaurant_ids):
    managed = Grant.objects.filter(
        user=actor,
        role="restaurant",
        active=True,
        member_role__in=("owner", "manager"),
        restaurant_id__in=restaurant_ids,
        user__is_active=True,
        user__is_verified=True,
        user__closed_at=None,
    ).values_list("restaurant_id", flat=True)
    return bool(restaurant_ids) and set(restaurant_ids) <= set(managed)


def validate_terms(actor, restaurant, data):
    """Validate every captured rule, including explicit funding and ownership scope."""
    if not isinstance(data, dict) and not hasattr(data, "getlist"):
        raise _invalid()
    code = _code(data)
    title_en = _text(data, "title_en", 120)
    title_ar = _text(data, "title_ar", 120)
    terms_en = _text(data, "terms_en", 2000)
    terms_ar = _text(data, "terms_ar", 2000)
    active_from = _datetime(data, "active_from")
    active_until = _datetime(data, "active_until")
    if active_until <= active_from or active_until <= timezone.now():
        raise _invalid()

    min_spend = _decimal(data, "min_spend")
    if min_spend is None or min_spend < 0:
        raise _invalid()
    currency = data.get("currency")
    if not isinstance(currency, str):
        raise _invalid()
    try:
        validate_currency(currency)
    except ValidationError:
        raise _invalid() from None

    benefit_type = data.get("benefit_type")
    benefit_value = _decimal(data, "benefit_value")
    benefit_cap = _decimal(data, "benefit_cap", required=False)
    budget = _decimal(data, "budget")
    if budget is None or budget <= 0:
        raise _invalid()
    _benefit_checks(benefit_type, benefit_value, benefit_cap, budget)
    if benefit_type == "fixed":
        benefit_cap = None

    max_uses = _integer(data, "max_uses")
    per_account_limit = _integer(data, "per_account_limit")
    if max_uses is not None and per_account_limit is not None and per_account_limit > max_uses:
        raise _invalid()

    platform_funding = _decimal(data, "platform_funding_percent")
    restaurant_funding = _decimal(data, "restaurant_funding_percent")
    _funding_checks(platform_funding, restaurant_funding)

    eligible_ids = _uuid_list(data, "eligible_restaurant_ids") or [restaurant.pk]
    restaurants = list(Restaurant.objects.filter(pk__in=eligible_ids, suspended=False))
    if len(restaurants) != len(eligible_ids) or not _manages_all(actor, eligible_ids):
        raise _invalid()
    restaurant_by_id = {item.pk: item for item in restaurants}
    eligible_restaurants = [restaurant_by_id[pk] for pk in eligible_ids]

    item_ids = _uuid_list(data, "eligible_item_ids")
    items = list(
        MenuItem.objects.select_related("section").filter(
            pk__in=item_ids, section__restaurant_id__in=eligible_ids
        )
    )
    if len(items) != len(item_ids) or any(item.currency != currency for item in items):
        raise _invalid()

    return {
        "code": code,
        "title_en": title_en,
        "title_ar": title_ar,
        "terms_en": terms_en,
        "terms_ar": terms_ar,
        "active_from": active_from,
        "active_until": active_until,
        "min_spend": min_spend,
        "currency": currency,
        "benefit_type": benefit_type,
        "benefit_value": benefit_value,
        "benefit_cap": benefit_cap,
        "budget": budget,
        "max_uses": max_uses,
        "per_account_limit": per_account_limit,
        "platform_funding_percent": platform_funding,
        "restaurant_funding_percent": restaurant_funding,
        "eligible_restaurants": eligible_restaurants,
        "eligible_items": items,
    }


def _assign_terms(version, terms):
    for field in CampaignVersion.TERM_FIELDS:
        setattr(version, field, terms[field])


def _set_eligibility(version, terms):
    version.eligible_restaurants.set(terms["eligible_restaurants"])
    version.eligible_items.set(terms["eligible_items"])


def _event(campaign, version, actor, action, from_status="", to_status="", **kwargs):
    return CampaignEvent.objects.create(
        campaign=campaign,
        version=version,
        actor=actor,
        action=action,
        from_status=from_status,
        to_status=to_status,
        **kwargs,
    )


@transaction.atomic
def create_campaign(actor, restaurant, data):
    terms = validate_terms(actor, restaurant, data)
    if Campaign.objects.filter(code=terms["code"]).exists():
        raise PromotionError("code_taken", 409)
    try:
        campaign = Campaign.objects.create(
            code=terms["code"], restaurant=restaurant, created_by=actor
        )
    except IntegrityError:
        raise PromotionError("code_taken", 409) from None
    version = CampaignVersion(campaign=campaign, number=1, status=CampaignVersion.Status.DRAFT)
    _assign_terms(version, terms)
    version.save()
    _set_eligibility(version, terms)
    _event(
        campaign,
        version,
        actor,
        CampaignEvent.Action.CREATED,
        to_status=campaign.status,
        metadata={"version": 1},
    )
    return campaign


@transaction.atomic
def save_draft(actor, campaign, data, revision):
    if revision is None:
        raise _invalid()
    if campaign.revision != revision:
        raise PromotionError("stale_revision", 409)
    if campaign.status == Campaign.Status.SUBMITTED:
        raise PromotionError("invalid_transition", 409)
    terms = validate_terms(actor, campaign.restaurant, data)
    if terms["code"] != campaign.code:
        raise _invalid()
    before = campaign.status
    draft = (
        campaign.versions.select_for_update().filter(status=CampaignVersion.Status.DRAFT).first()
    )
    if draft is None:
        last = campaign.versions.order_by("-number").values_list("number", flat=True).first()
        draft = CampaignVersion(
            campaign=campaign,
            number=(last or 0) + 1,
            status=CampaignVersion.Status.DRAFT,
        )
    _assign_terms(draft, terms)
    draft.save()
    _set_eligibility(draft, terms)
    if campaign.active_version_id is None and campaign.status == Campaign.Status.REJECTED:
        campaign.status = Campaign.Status.DRAFT
    campaign.revision += 1
    campaign.save(update_fields=["status", "revision", "updated_at"])
    _event(
        campaign,
        draft,
        actor,
        CampaignEvent.Action.SAVED,
        from_status=before,
        to_status=campaign.status,
        metadata={"version": draft.number},
    )
    return campaign


@transaction.atomic
def submit_campaign(actor, campaign, revision):
    if revision is None:
        raise _invalid()
    if campaign.revision != revision:
        raise PromotionError("stale_revision", 409)
    if campaign.status == Campaign.Status.SUBMITTED:
        raise PromotionError("invalid_transition", 409)
    draft = (
        campaign.versions.select_for_update().filter(status=CampaignVersion.Status.DRAFT).first()
    )
    if draft is None:
        raise PromotionError("invalid_transition", 409)
    if draft.active_until <= timezone.now():
        raise _invalid()
    if not _manages_all(actor, list(draft.eligible_restaurants.values_list("pk", flat=True))):
        raise PromotionError("forbidden", 403)
    now = timezone.now()
    before = campaign.status
    draft.status = CampaignVersion.Status.SUBMITTED
    draft.submitted_at = now
    draft.save(update_fields=["status", "submitted_at"])
    # A submission may keep an already live version running. A paused one
    # must stay offline even if the reviewer rejects the replacement.
    if before == Campaign.Status.PAUSED:
        campaign.active_version = None
    campaign.status = Campaign.Status.SUBMITTED
    campaign.revision += 1
    campaign.save(update_fields=["active_version", "status", "revision", "updated_at"])
    _event(
        campaign,
        draft,
        actor,
        CampaignEvent.Action.SUBMITTED,
        from_status=before,
        to_status=campaign.status,
        metadata={"version": draft.number},
    )
    return campaign


def _validate_stored(version):
    _funding_checks(version.platform_funding_percent, version.restaurant_funding_percent)
    if version.active_until <= version.active_from or version.min_spend < 0:
        raise _invalid()
    if version.budget <= 0:
        raise _invalid()
    _benefit_checks(
        version.benefit_type,
        version.benefit_value,
        version.benefit_cap,
        version.budget,
    )
    if not version.eligible_restaurants.exists():
        raise _invalid()


@transaction.atomic
def review_campaign(actor, campaign, action, revision, reason=""):
    if revision is None:
        raise _invalid()
    if campaign.revision != revision:
        raise PromotionError("stale_revision", 409)
    if not isinstance(reason, str) or len(reason) > 500:
        raise _invalid()
    reason = reason.strip()
    now = timezone.now()
    before = campaign.status

    if action == "approve":
        if campaign.status != Campaign.Status.SUBMITTED:
            raise PromotionError("invalid_transition", 409)
        version = (
            campaign.versions.select_for_update()
            .filter(status=CampaignVersion.Status.SUBMITTED)
            .first()
        )
        if version is None:
            raise PromotionError("invalid_transition", 409)
        _validate_stored(version)
        if version.active_until <= now:
            raise _invalid()
        previous = campaign.active_version
        if previous is not None and previous.pk != version.pk:
            previous = CampaignVersion.objects.select_for_update().get(pk=previous.pk)
            previous.status = CampaignVersion.Status.SUPERSEDED
            previous.save(update_fields=["status"])
        version.status = CampaignVersion.Status.APPROVED
        version.reviewed_by = actor
        version.reviewed_at = now
        version.decision_reason = reason
        version.save(update_fields=["status", "reviewed_by", "reviewed_at", "decision_reason"])
        campaign.active_version = version
        campaign.status = Campaign.Status.APPROVED
        campaign.reviewed_by = actor
        campaign.reviewed_at = now
        campaign.decision_reason = reason
        event_action = CampaignEvent.Action.APPROVED
    elif action == "reject":
        if campaign.status != Campaign.Status.SUBMITTED:
            raise PromotionError("invalid_transition", 409)
        if not reason:
            raise PromotionError("reason_required", 400)
        version = (
            campaign.versions.select_for_update()
            .filter(status=CampaignVersion.Status.SUBMITTED)
            .first()
        )
        if version is None:
            raise PromotionError("invalid_transition", 409)
        version.status = CampaignVersion.Status.REJECTED
        version.reviewed_by = actor
        version.reviewed_at = now
        version.decision_reason = reason
        version.save(update_fields=["status", "reviewed_by", "reviewed_at", "decision_reason"])
        campaign.status = (
            Campaign.Status.APPROVED if campaign.active_version_id else Campaign.Status.REJECTED
        )
        campaign.reviewed_by = actor
        campaign.reviewed_at = now
        campaign.decision_reason = reason
        event_action = CampaignEvent.Action.REJECTED
    elif action == "pause":
        if campaign.status != Campaign.Status.APPROVED or not campaign.active_version_id:
            raise PromotionError("invalid_transition", 409)
        version = CampaignVersion.objects.select_for_update().get(pk=campaign.active_version_id)
        campaign.status = Campaign.Status.PAUSED
        campaign.reviewed_by = actor
        campaign.reviewed_at = now
        campaign.decision_reason = reason
        event_action = CampaignEvent.Action.PAUSED
    elif action == "resume":
        if campaign.status != Campaign.Status.PAUSED or not campaign.active_version_id:
            raise PromotionError("invalid_transition", 409)
        version = CampaignVersion.objects.select_for_update().get(pk=campaign.active_version_id)
        if version.active_until <= now:
            raise _invalid()
        campaign.status = Campaign.Status.APPROVED
        campaign.reviewed_by = actor
        campaign.reviewed_at = now
        campaign.decision_reason = reason
        event_action = CampaignEvent.Action.RESUMED
    else:
        raise PromotionError("invalid_transition", 409)

    campaign.revision += 1
    campaign.save(
        update_fields=[
            "active_version",
            "status",
            "revision",
            "reviewed_by",
            "reviewed_at",
            "decision_reason",
            "updated_at",
        ]
    )
    _event(
        campaign,
        version,
        actor,
        event_action,
        from_status=before,
        to_status=campaign.status,
        reason=reason,
        metadata={"version": version.number},
    )
    return campaign
