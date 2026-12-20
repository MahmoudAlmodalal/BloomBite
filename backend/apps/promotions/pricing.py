"""Server-side coupon pricing with exact rounding and line-level funding apportionment."""

from decimal import ROUND_HALF_UP, Decimal

from django.utils import timezone

from apps.catalog.selectors.restaurants import published_items, visible_restaurants

from .eligibility import LIVE_STATUSES, promotions_enabled
from .models import Campaign, CampaignVersion
from .redemptions import available

ZERO = Decimal("0.00")
PENNY = Decimal("0.01")
HUNDRED = Decimal(100)


def _money(value: Decimal) -> Decimal:
    return value.quantize(PENNY, rounding=ROUND_HALF_UP)


def _fmt(value: Decimal) -> str:
    return format(_money(value), ".2f")


def _to_cents(value: Decimal) -> int:
    return int(_money(value) * 100)


def _fmt_cents(cents: int) -> str:
    return format(Decimal(cents) / HUNDRED, ".2f")


def _apportion(total_cents: int, weights: list[int]) -> list[int]:
    """Apportion integer cents proportionally using largest remainder (ties to earlier line)."""
    weight_sum = sum(weights)
    if total_cents <= 0 or weight_sum <= 0:
        return [0] * len(weights)
    quotients = []
    remainders = []
    for idx, weight in enumerate(weights):
        q, r = divmod(total_cents * weight, weight_sum)
        quotients.append(q)
        remainders.append((r, -idx, idx))
    shortfall = total_cents - sum(quotients)
    remainders.sort(reverse=True)
    for _, _, idx in remainders[:shortfall]:
        quotients[idx] += 1
    return quotients


def _fail(requested: str, reason: str) -> dict:
    return {"coupon_code": requested, "coupon_error": reason}


def price_coupon(code, lines, currency, customer, *, lock=False):
    """Price one optional coupon against repriced merchandise lines.

    Returns ``{}`` when no code is requested, ``{"coupon_code", "coupon_error"}``
    when ineligible, or ``{"coupon_code", "promotion"}`` with private line-level
    funding allocations to be stored in the signed quote / order snapshot.
    """
    if code is None:
        return {}
    if not isinstance(code, str):
        return _fail("", "invalid")
    requested = code.strip()
    if not requested:
        return {}
    if not promotions_enabled():
        return _fail(requested, "disabled")

    campaign = (
        Campaign.objects.select_related("active_version").filter(code__iexact=requested).first()
    )
    if campaign is None:
        return _fail(requested, "invalid")
    if campaign.status == Campaign.Status.PAUSED:
        return _fail(requested, "disabled")
    version = campaign.active_version
    if (
        campaign.status not in LIVE_STATUSES
        or version is None
        or version.status != CampaignVersion.Status.APPROVED
    ):
        return _fail(requested, "invalid")

    now = timezone.now()
    if not (version.active_from <= now < version.active_until):
        return _fail(requested, "time")
    if currency != version.currency:
        return _fail(requested, "currency")

    configured_restaurants = {
        str(pk) for pk in version.eligible_restaurants.values_list("pk", flat=True)
    }
    scope_restaurants = configured_restaurants or {str(campaign.restaurant_id)}
    visible_restaurant_ids = {
        str(pk)
        for pk in visible_restaurants()
        .filter(pk__in=scope_restaurants)
        .values_list("pk", flat=True)
    }
    configured_items = {str(pk) for pk in version.eligible_items.values_list("pk", flat=True)}
    if configured_items:
        visible_item_ids = {
            str(pk)
            for pk in published_items()
            .filter(pk__in=configured_items, section__restaurant_id__in=visible_restaurant_ids)
            .values_list("pk", flat=True)
        }
    else:
        visible_item_ids = None

    line_info = []
    eligible_subtotal = ZERO
    has_eligible = False
    for line in lines:
        amount = _money(Decimal(str(line["amount"])))
        eligible = (
            line.get("restaurant_id") in visible_restaurant_ids
            and (visible_item_ids is None or line.get("item_id") in visible_item_ids)
            and line.get("currency", currency) == version.currency
        )
        line_info.append((amount, eligible))
        if eligible:
            has_eligible = True
            eligible_subtotal += amount

    if not has_eligible:
        return _fail(requested, "target")
    if eligible_subtotal < version.min_spend:
        return _fail(requested, "minimum")

    if version.benefit_type == CampaignVersion.BenefitType.FIXED:
        discount = _money(version.benefit_value)
    else:
        discount = _money(eligible_subtotal * version.benefit_value / HUNDRED)
        if version.benefit_cap is not None:
            discount = min(discount, _money(version.benefit_cap))
    discount = _money(min(discount, eligible_subtotal))

    expected_version_id = campaign.active_version_id
    if not available(campaign, customer, discount, lock=lock):
        return _fail(requested, "usage")
    if lock:
        campaign.refresh_from_db(fields=["status", "active_version_id"])
        if campaign.status == Campaign.Status.PAUSED:
            return _fail(requested, "disabled")
        if (
            campaign.status not in LIVE_STATUSES
            or campaign.active_version_id != expected_version_id
        ):
            return _fail(requested, "invalid")

    discount_cents = _to_cents(discount)
    eligible_weights = [_to_cents(amt) if ok else 0 for amt, ok in line_info]
    line_discounts = _apportion(discount_cents, eligible_weights)
    platform_total_cents = _to_cents(_money(discount * version.platform_funding_percent / HUNDRED))
    line_platforms = _apportion(platform_total_cents, line_discounts)

    allocations = [
        {
            "discount": _fmt_cents(d),
            "platform": _fmt_cents(p),
            "restaurant": _fmt_cents(d - p),
        }
        for d, p in zip(line_discounts, line_platforms, strict=True)
    ]
    return {
        "coupon_code": requested,
        "promotion": {
            "campaign_id": str(campaign.pk),
            "version_id": str(version.pk),
            "code": campaign.code,
            "platform_percent": _fmt(version.platform_funding_percent),
            "discount": _fmt(discount),
            "allocations": allocations,
        },
    }
