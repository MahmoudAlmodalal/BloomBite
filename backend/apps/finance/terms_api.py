"""Browser-only JSON API for inspecting and managing commercial finance terms versions."""

from django.conf import settings
from django.db.models import Count, Q
from django.http import JsonResponse
from django.urls import path

from apps.accounts import core
from apps.accounts.console import console_denial
from apps.catalog.models import Restaurant

from . import views
from .terms import (
    FinanceTerms,
    OrderTermsSnapshot,
    SettlementIneligibleError,
    TermsStatus,
    applicable_terms,
    assert_settlement_eligible,
    serialize_snapshot,
    serialize_terms,
)

MAX_ITEMS = 100
_LIST_PARAMS = frozenset({"restaurant_id", "currency", "status", "at"})
_ORDER_PARAMS = frozenset({"restaurant_id", "order_id", "reference", "settlement_eligible"})
_CHECK_PARAMS = frozenset({"order_id", "reference"})


def _private_json(payload, status=200):
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


def _private_error(code, status=400):
    response = core.error(code, status)
    response["Cache-Control"] = "private, no-store"
    return response


def _validate_params(params, allowed):
    if set(params) - allowed:
        return False
    return all(len(params.getlist(key)) == 1 for key in params)


def _json_mutation(request, fn):
    if request.content_type != "application/json":
        denial = console_denial(request, "finance")
        if denial is not None:
            denial["Cache-Control"] = "private, no-store"
            return denial
        return _private_error("invalid", 400)
    response = views._run_json_mutation(request, fn)
    response["Cache-Control"] = "private, no-store"
    return response


@core.endpoint(method="GET", access="platform")
def list_terms(request):
    """List bounded finance terms versions with summary, selector options, and optional lookup."""
    denial = console_denial(request, "finance")
    if denial is not None:
        denial["Cache-Control"] = "private, no-store"
        return denial
    if not _validate_params(request.GET, _LIST_PARAMS):
        return _private_error("invalid", 400)

    base_qs = FinanceTerms.objects.select_related("restaurant").order_by(
        "-effective_from", "-created_at", "id"
    )
    restaurant_id = None
    restaurant_filter = ""
    raw_restaurant = request.GET.get("restaurant_id", "")
    if raw_restaurant:
        restaurant_id = views._parse_uuid(raw_restaurant)
        if restaurant_id is None:
            return _private_error("invalid_restaurant", 400)
        restaurant_filter = str(restaurant_id)
        base_qs = base_qs.filter(restaurant_id=restaurant_id)

    currency = None
    currency_filter = ""
    raw_currency = request.GET.get("currency", "")
    if raw_currency:
        currency = raw_currency.strip()
        if not views._CURRENCY_RE.fullmatch(currency):
            return _private_error("invalid_currency", 400)
        currency_filter = currency
        base_qs = base_qs.filter(currency=currency)

    counts = base_qs.aggregate(
        total=Count("pk"),
        draft=Count("pk", filter=Q(status=TermsStatus.DRAFT)),
        approved=Count("pk", filter=Q(status=TermsStatus.APPROVED)),
        pending_signoff=Count(
            "pk",
            filter=Q(status=TermsStatus.DRAFT, payout_evidence_signed_off_at__isnull=True),
        ),
    )

    qs = base_qs
    status_filter = request.GET.get("status", "")
    if status_filter:
        if status_filter not in TermsStatus.values:
            return _private_error("invalid_status", 400)
        qs = qs.filter(status=status_filter)

    applicable = None
    at_filter = request.GET.get("at", "")
    if at_filter:
        at, valid = views._parse_utc_datetime(at_filter)
        if not valid or restaurant_id is None or currency is None:
            return _private_error("invalid_effective_date", 400)
        found = applicable_terms(restaurant_id, currency, at=at)
        applicable = serialize_terms(found) if found is not None else None
        at_filter = at.isoformat()

    total_count = qs.count()
    items = list(qs[:MAX_ITEMS])
    restaurants = [
        {
            "id": str(r.pk),
            "slug": r.slug,
            "name_en": r.name_en,
            "name_ar": r.name_ar,
        }
        for r in Restaurant.objects.order_by("slug").only("id", "slug", "name_en", "name_ar")
    ]
    return _private_json(
        {
            "terms": [serialize_terms(item) for item in items],
            "total_count": total_count,
            "truncated": total_count > MAX_ITEMS,
            "summary": {
                "total": counts["total"] or 0,
                "draft": counts["draft"] or 0,
                "approved": counts["approved"] or 0,
                "pending_signoff": counts["pending_signoff"] or 0,
            },
            "applicable": applicable,
            "restaurants": restaurants,
            "currencies": list(settings.CATALOG_CURRENCIES),
            "filters": {
                "restaurant_id": restaurant_filter,
                "currency": currency_filter,
                "status": status_filter,
                "at": at_filter,
            },
        }
    )


@core.endpoint(method="POST", access="platform")
def create_terms(request):
    """Create a draft agreement via the existing finance terms view logic."""
    return _json_mutation(request, views._do_create)


@core.endpoint(method="POST", access="platform")
def update_terms(request):
    """Update a draft agreement (clears sign-off when policy or evidence reference changes)."""
    return _json_mutation(request, views._do_update)


@core.endpoint(method="POST", access="platform")
def sign_off_terms(request):
    """Record payout evidence sign-off on a draft agreement."""
    return _json_mutation(request, views._do_sign_off)


@core.endpoint(method="POST", access="platform")
def approve_terms(request):
    """Approve and activate a signed-off draft agreement."""
    return _json_mutation(request, views._do_approve)


@core.endpoint(method="GET", access="platform")
def list_terms_orders(request):
    """List bounded frozen checkout order terms snapshots."""
    denial = console_denial(request, "finance")
    if denial is not None:
        denial["Cache-Control"] = "private, no-store"
        return denial
    if not _validate_params(request.GET, _ORDER_PARAMS):
        return _private_error("invalid", 400)

    qs = OrderTermsSnapshot.objects.select_related("order", "terms").order_by("-captured_at", "-id")
    raw_restaurant = request.GET.get("restaurant_id", "")
    if raw_restaurant:
        restaurant_id = views._parse_uuid(raw_restaurant)
        if restaurant_id is None:
            return _private_error("invalid_restaurant", 400)
        qs = qs.filter(order__restaurant_id=restaurant_id)

    raw_order_id = request.GET.get("order_id", "")
    if raw_order_id:
        order_id = views._parse_uuid(raw_order_id)
        if order_id is None:
            return _private_error("invalid_order_id", 400)
        qs = qs.filter(order_id=order_id)

    raw_ref = request.GET.get("reference", "")
    if raw_ref:
        ref = raw_ref.strip().upper()
        if len(ref) > 24 or "\x00" in ref:
            return _private_error("invalid_reference", 400)
        qs = qs.filter(order__reference=ref)

    raw_eligible = request.GET.get("settlement_eligible")
    if raw_eligible is not None and raw_eligible != "":
        if raw_eligible not in ("true", "false", "1", "0"):
            return _private_error("invalid", 400)
        eligible, _ = views._parse_bool(raw_eligible)
        qs = qs.filter(settlement_eligible=eligible)

    return _private_json({"orders": [serialize_snapshot(item) for item in qs[:MAX_ITEMS]]})


@core.endpoint(method="GET", access="platform")
def settlement_check(request):
    """Verify whether an order holds eligible frozen terms for settlement."""
    denial = console_denial(request, "finance")
    if denial is not None:
        denial["Cache-Control"] = "private, no-store"
        return denial
    if not _validate_params(request.GET, _CHECK_PARAMS):
        return _private_error("invalid", 400)

    order, status, err = views._find_order_from_query(request.GET)
    if err is not None:
        return _private_error(err, status)
    try:
        snapshot = assert_settlement_eligible(order)
    except SettlementIneligibleError as exc:
        return _private_json(
            {
                "eligible": False,
                "error": "settlement_ineligible",
                "reason": exc.reason,
                "order_id": str(order.pk),
                "reference": order.reference,
            },
            status=409,
        )
    return _private_json(
        {
            "eligible": True,
            "order_id": str(order.pk),
            "reference": order.reference,
            "snapshot": serialize_snapshot(snapshot),
        }
    )


urlpatterns = [
    path("staff/terms", list_terms),
    path("staff/terms/create", create_terms),
    path("staff/terms/update", update_terms),
    path("staff/terms/sign-off", sign_off_terms),
    path("staff/terms/approve", approve_terms),
    path("staff/terms/orders", list_terms_orders),
    path("staff/terms/settlement-check", settlement_check),
]
