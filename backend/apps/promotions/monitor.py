"""Campaign usage dashboard API and HTML views for owners and platform staff."""

from decimal import Decimal
from uuid import UUID

from django.db import transaction
from django.http import JsonResponse
from django.urls import path

from apps.accounts.core import endpoint, error, require_scope
from apps.accounts.rollout import maybe_redirect_console

from .models import Campaign
from .redemptions import ZERO, usage

CENT = Decimal("0.01")


def _money(amount):
    return f"{Decimal(str(amount)).quantize(CENT):.2f}"


def _active_or_latest_version(campaign):
    if campaign.active_version is not None:
        return campaign.active_version
    versions = sorted(campaign.versions.all(), key=lambda item: item.number)
    return versions[-1] if versions else None


def _usage_row(campaign, *, language="en"):
    version = _active_or_latest_version(campaign)
    totals = usage(campaign)
    reserved_count = totals["reserved_count"]
    consumed_count = totals["consumed_count"]
    reserved_amount = totals["reserved_amount"]
    consumed_amount = totals["consumed_amount"]
    used_count = reserved_count + consumed_count
    used_amount = reserved_amount + consumed_amount

    restaurant = campaign.restaurant
    restaurant_name = restaurant.name_ar if language == "ar" else restaurant.name_en

    if version is None:
        currency = None
        budget = None
        max_uses = None
        per_account_limit = None
        unlimited_uses = None
        remaining_uses = None
        remaining_budget = None
        uses_exhausted = False
        budget_exhausted = False
    else:
        currency = version.currency
        budget = _money(version.budget)
        max_uses = version.max_uses
        per_account_limit = version.per_account_limit
        unlimited_uses = max_uses is None
        remaining_uses = None if unlimited_uses else max(0, max_uses - used_count)
        remaining_budget = _money(max(ZERO, version.budget - used_amount))
        uses_exhausted = not unlimited_uses and used_count >= max_uses
        budget_exhausted = (version.budget - used_amount) <= ZERO

    return {
        "id": str(campaign.pk),
        "code": campaign.code,
        "status": campaign.status,
        "restaurant_id": str(campaign.restaurant_id),
        "restaurant_name": restaurant_name,
        "restaurant_slug": restaurant.slug,
        "active_version_id": (
            str(campaign.active_version_id) if campaign.active_version_id else None
        ),
        "version_number": version.number if version else None,
        "currency": currency,
        "budget": budget,
        "max_uses": max_uses,
        "per_account_limit": per_account_limit,
        "unlimited_uses": unlimited_uses,
        "reserved_count": reserved_count,
        "consumed_count": consumed_count,
        "used_count": used_count,
        "remaining_uses": remaining_uses,
        "reserved_amount": _money(reserved_amount),
        "consumed_amount": _money(consumed_amount),
        "used_amount": _money(used_amount),
        "remaining_budget": remaining_budget,
        "uses_exhausted": uses_exhausted,
        "budget_exhausted": budget_exhausted,
    }


def _load_rows(request, queryset):
    keys = set(request.GET)
    if request.resolver_match.url_name == "promotionMonitor" and request.GET.get("legacy") == "1":
        keys.discard("legacy")
    if keys not in ({"grant_id"}, {"grant_id", "campaign_id"}):
        return None, error("invalid")
    if "campaign_id" in keys:
        values = request.GET.getlist("campaign_id")
        if len(values) != 1:
            return None, error("invalid")
        try:
            pk = UUID(values[0])
        except ValueError:
            return None, error("invalid")
        queryset = queryset.filter(pk=pk)
    campaigns = list(
        queryset.select_related("restaurant", "active_version")
        .prefetch_related("versions")
        .order_by("-updated_at", "-id")
    )
    if "campaign_id" in keys and not campaigns:
        return None, error("not_found", 404)
    language = request.identity.language
    return [_usage_row(c, language=language) for c in campaigns], None


@endpoint(method="GET", access="restaurant")
@transaction.atomic
def owner_usage(request):
    denied = require_scope(request, "owner")
    if denied is not None:
        return denied
    restaurant = request.login_session.grant.restaurant
    rows, err = _load_rows(request, Campaign.objects.filter(restaurant=restaurant))
    if err is not None:
        return err
    return _response(request, rows)


@endpoint(method="GET", access="platform")
@transaction.atomic
def platform_usage(request):
    denied = require_scope(request, "operations")
    if denied is not None:
        return denied
    rows, err = _load_rows(request, Campaign.objects.all())
    if err is not None:
        return err
    return _response(request, rows)


def _response(request, rows):
    if request.resolver_match.url_name != "promotionMonitor":
        return JsonResponse({"campaigns": rows})
    if request.login_session.native:
        return error("forbidden", 403)
    root = "/admin" if request.login_session.grant.role == "platform" else "/workspace"
    redirect = maybe_redirect_console(
        request, "promotions", f"{root}/promotions?view=usage", ("campaign_id",)
    )
    if redirect is not None:
        return redirect
    response = JsonResponse({"error": "legacy_html_retired"}, status=410)
    response["Cache-Control"] = "no-store"
    return response


urlpatterns = [
    path("workspace/promotions/monitor", owner_usage, name="promotionMonitor"),
    path("staff/console/promotions/usage", platform_usage, name="promotionMonitor"),
    path("workspace/promotions/usage", owner_usage),
    path("staff/promotions/usage", platform_usage),
]
