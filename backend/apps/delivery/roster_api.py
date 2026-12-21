"""Browser-only JSON API for managing drivers, fleets, and their associations."""

import math
from types import SimpleNamespace
from uuid import UUID

from django.core.exceptions import ObjectDoesNotExist
from django.db import transaction
from django.db.models import Count, Q
from django.http import JsonResponse, QueryDict
from django.urls import path

from apps.accounts import core
from apps.accounts.console import console_denial
from apps.accounts.models import Grant
from apps.catalog.models import Restaurant

from . import drivers
from .models import Driver, fleet_enabled

DEFAULT_PAGE_SIZE = 30
MAX_PAGE_SIZE = 50
MAX_PAGE = 10_000
MAX_FLEET_DRIVERS = 100
_DRIVERS_QUERY_PARAMS = frozenset({"fleet", "status", "page", "page_size"})
_FLEETS_QUERY_PARAMS = frozenset({"fleet"})
_VALID_STATUSES = frozenset({"", "pending", "approved", "suspended"})
_ACTIONS = frozenset({"approve", "suspend"})
_POST_KEYS = frozenset({"grant_id", "driver_id", "revision", "action", "fleet"})
_LEGACY_ROSTER = "/api/v1/staff/console/drivers"
_LEGACY_DISPATCH = "/api/v1/staff/console/dispatch"
_LEGACY_DELIVERY = "/api/v1/staff/console/delivery"


def _private_json(payload: dict, status: int = 200) -> JsonResponse:
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


def _parse_int(raw: str, *, default: int, minimum: int, maximum: int) -> int | None:
    if raw == "":
        return default
    if not raw.isascii() or not raw.isdigit() or len(raw) > 9:
        return None
    value = int(raw)
    if value < minimum or value > maximum:
        return None
    return value


def _parse_fleet_filter(raw: str) -> tuple[str | None, UUID | None]:
    """Return (kind, uuid) where kind in {'', 'pending', 'platform', 'restaurant'} or None."""
    if raw in ("", "pending", "platform"):
        return raw, None
    try:
        return "restaurant", UUID(raw)
    except ValueError:
        return None, None


def _driver_or_none(grant: Grant) -> Driver | None:
    try:
        return grant.driver
    except ObjectDoesNotExist:
        return None


def _links(fleet: str = "") -> dict:
    legacy = f"{_LEGACY_ROSTER}?fleet={fleet}" if fleet else _LEGACY_ROSTER
    return {"legacy_roster": legacy, "dispatch_console": _LEGACY_DISPATCH}


def _fleet_option(restaurant: Restaurant | None) -> dict:
    if restaurant is None:
        return {
            "key": "platform",
            "mode": "platform",
            "slug": "platform",
            "name_en": "Platform",
            "name_ar": "المنصة",
            "is_visible": True,
            "enabled": bool(fleet_enabled("platform")),
        }
    return {
        "key": str(restaurant.pk),
        "mode": "merchant",
        "slug": restaurant.slug,
        "name_en": restaurant.name_en or restaurant.slug,
        "name_ar": restaurant.name_ar or restaurant.slug,
        "is_visible": bool(restaurant.is_visible),
        "enabled": bool(fleet_enabled("merchant")),
    }


def _fleet_summary(restaurant: Restaurant | None, counts: dict) -> dict:
    opt = _fleet_option(restaurant)
    key = None if restaurant is None else restaurant.pk
    bucket = counts.get(key) or {}
    available = int(bucket.get("available_count", 0))
    return {
        **opt,
        "approved_count": int(bucket.get("approved_count", 0)),
        "available_count": available,
        "unavailable_count": int(bucket.get("unavailable_count", 0)),
        "suspended_count": int(bucket.get("suspended_count", 0)),
        "eligible_count": available if opt["enabled"] else 0,
        "delivery_console_href": (
            f"{_LEGACY_DELIVERY}?restaurant_id={restaurant.pk}" if restaurant else None
        ),
        "legacy_roster_href": f"{_LEGACY_ROSTER}?fleet={opt['key']}",
    }


def _fleet_counts() -> dict:
    rows = (
        Driver.objects.filter(grant__in=drivers._drivers())
        .values("restaurant_id")
        .annotate(
            approved_count=Count("id", filter=Q(approved=True)),
            available_count=Count("id", filter=Q(approved=True, available=True)),
            unavailable_count=Count("id", filter=Q(approved=True, available=False)),
            suspended_count=Count("id", filter=Q(approved=False)),
        )
    )
    return {row["restaurant_id"]: row for row in rows}


def _serialize_driver(grant: Grant, current_user_id: int) -> dict:
    driver = _driver_or_none(grant)
    if driver is None:
        return {
            "id": grant.pk,
            "email": grant.user.email,
            "revision": grant.revision,
            "state": "pending",
            "approved": False,
            "available": False,
            "eligible": False,
            "mode": None,
            "fleet_key": None,
            "fleet_slug": None,
            "fleet_name_en": None,
            "fleet_name_ar": None,
            "is_self": grant.user_id == current_user_id,
        }
    restaurant = driver.restaurant
    mode = driver.mode
    enabled = bool(fleet_enabled(mode))
    return {
        "id": grant.pk,
        "email": grant.user.email,
        "revision": grant.revision,
        "state": "approved" if driver.approved else "suspended",
        "approved": bool(driver.approved),
        "available": bool(driver.available),
        "eligible": bool(driver.approved and driver.available and enabled),
        "mode": mode,
        "fleet_key": str(restaurant.pk) if restaurant else "platform",
        "fleet_slug": restaurant.slug if restaurant else "platform",
        "fleet_name_en": (restaurant.name_en or restaurant.slug) if restaurant else "Platform",
        "fleet_name_ar": (restaurant.name_ar or restaurant.slug) if restaurant else "المنصة",
        "is_self": grant.user_id == current_user_id,
    }


def _list_drivers(request) -> JsonResponse:
    if set(request.GET) - _DRIVERS_QUERY_PARAMS or any(
        len(request.GET.getlist(key)) != 1 for key in request.GET
    ):
        return _private_json({"error": "invalid_query"}, 400)

    fleet_raw = request.GET.get("fleet", "")
    fleet_kind, fleet_uuid = _parse_fleet_filter(fleet_raw)
    if fleet_kind is None:
        return _private_json({"error": "invalid_fleet"}, 400)

    status_filter = request.GET.get("status", "")
    if status_filter not in _VALID_STATUSES:
        return _private_json({"error": "invalid_status"}, 400)

    page = _parse_int(request.GET.get("page", ""), default=1, minimum=1, maximum=MAX_PAGE)
    if page is None:
        return _private_json({"error": "invalid_page"}, 400)

    page_size = _parse_int(
        request.GET.get("page_size", ""),
        default=DEFAULT_PAGE_SIZE,
        minimum=1,
        maximum=MAX_PAGE_SIZE,
    )
    if page_size is None:
        return _private_json({"error": "invalid_page_size"}, 400)

    queryset = (
        drivers._drivers()
        .select_related("user", "driver", "driver__restaurant")
        .order_by("user__email", "id")
    )
    if fleet_kind == "pending":
        queryset = queryset.filter(driver__isnull=True)
    elif fleet_kind == "platform":
        queryset = queryset.filter(driver__isnull=False, driver__restaurant=None)
    elif fleet_kind == "restaurant":
        queryset = queryset.filter(driver__restaurant_id=fleet_uuid)

    if status_filter == "pending":
        queryset = queryset.filter(driver__isnull=True)
    elif status_filter == "approved":
        queryset = queryset.filter(driver__approved=True)
    elif status_filter == "suspended":
        queryset = queryset.filter(driver__isnull=False, driver__approved=False)

    total_count = queryset.count()
    total_pages = math.ceil(total_count / page_size) if total_count > 0 else 0
    offset = (page - 1) * page_size
    rows = list(queryset[offset : offset + page_size]) if offset < total_count else []
    restaurants = list(Restaurant.objects.order_by("slug"))
    current_user_id = request.identity.pk

    return _private_json(
        {
            "current_grant_id": request.login_session.grant_id,
            "current_user_id": current_user_id,
            "items": [_serialize_driver(row, current_user_id) for row in rows],
            "fleets": [_fleet_option(None), *[_fleet_option(r) for r in restaurants]],
            "platform_enabled": bool(fleet_enabled("platform")),
            "merchant_enabled": bool(fleet_enabled("merchant")),
            "page": page,
            "page_size": page_size,
            "total_count": total_count,
            "total_pages": total_pages,
            "has_next": total_pages > 0 and page < total_pages,
            "has_previous": page > 1 and total_count > 0,
            "fleet": fleet_raw,
            "status": status_filter,
            "links": _links(fleet_raw),
        }
    )


def _list_fleets(request) -> JsonResponse:
    if set(request.GET) - _FLEETS_QUERY_PARAMS or any(
        len(request.GET.getlist(key)) != 1 for key in request.GET
    ):
        return _private_json({"error": "invalid_query"}, 400)

    fleet_raw = request.GET.get("fleet", "")
    fleet_kind, fleet_uuid = _parse_fleet_filter(fleet_raw)
    if fleet_kind is None:
        return _private_json({"error": "invalid_fleet"}, 400)

    restaurants = list(Restaurant.objects.order_by("slug"))
    counts = _fleet_counts()
    summaries = [_fleet_summary(None, counts), *[_fleet_summary(r, counts) for r in restaurants]]
    pending_count = drivers._drivers().filter(driver__isnull=True).count()
    current_user_id = request.identity.pk

    selected_summary = None
    selected_rows: list[Grant] = []
    assignable_rows: list[Grant] = []
    base_qs = (
        drivers._drivers()
        .select_related("user", "driver", "driver__restaurant")
        .order_by("user__email", "id")
    )

    if fleet_kind == "pending":
        selected_rows = list(base_qs.filter(driver__isnull=True)[:MAX_FLEET_DRIVERS])
    elif fleet_kind == "platform":
        selected_summary = summaries[0]
        selected_rows = list(
            base_qs.filter(driver__isnull=False, driver__restaurant=None)[:MAX_FLEET_DRIVERS]
        )
        assignable_rows = list(
            base_qs.filter(
                Q(driver__isnull=True)
                | Q(driver__approved=False)
                | Q(driver__restaurant__isnull=False)
            )[:MAX_FLEET_DRIVERS]
        )
    elif fleet_kind == "restaurant":
        restaurant = next((r for r in restaurants if r.pk == fleet_uuid), None)
        if restaurant is None:
            return _private_json({"error": "fleet_not_found"}, 404)
        selected_summary = _fleet_summary(restaurant, counts)
        selected_rows = list(
            base_qs.filter(driver__restaurant_id=restaurant.pk)[:MAX_FLEET_DRIVERS]
        )
        assignable_rows = list(
            base_qs.filter(
                Q(driver__isnull=True)
                | Q(driver__approved=False)
                | Q(driver__restaurant__isnull=True)
                | ~Q(driver__restaurant_id=restaurant.pk)
            )[:MAX_FLEET_DRIVERS]
        )

    return _private_json(
        {
            "current_grant_id": request.login_session.grant_id,
            "current_user_id": current_user_id,
            "platform_enabled": bool(fleet_enabled("platform")),
            "merchant_enabled": bool(fleet_enabled("merchant")),
            "pending_count": pending_count,
            "fleets": summaries,
            "selected_fleet": selected_summary,
            "selected_drivers": [_serialize_driver(row, current_user_id) for row in selected_rows],
            "assignable_drivers": [
                _serialize_driver(row, current_user_id) for row in assignable_rows
            ],
            "fleet": fleet_raw,
            "links": _links(fleet_raw),
        }
    )


def _update_driver(request) -> JsonResponse:
    if request.content_type != "application/json":
        return _private_json({"error": "invalid"}, 400)
    data = request.data
    if set(data) != _POST_KEYS:
        return _private_json({"error": "invalid"}, 400)

    action = data.get("action")
    if not isinstance(action, str) or action not in _ACTIONS:
        return _private_json({"error": "invalid_action"}, 400)

    grant_id = data.get("grant_id")
    driver_id = data.get("driver_id")
    revision = data.get("revision")
    fleet = data.get("fleet")
    if (
        type(grant_id) is not int
        or grant_id <= 0
        or type(driver_id) is not int
        or not 0 < driver_id < 2**63
        or type(revision) is not int
        or revision < 1
        or not isinstance(fleet, str)
        or not 0 < len(fleet) <= 64
    ):
        return _private_json({"error": "invalid"}, 400)

    if action == "approve":
        fleet_kind, _ = _parse_fleet_filter(fleet)
        if fleet_kind not in ("platform", "restaurant"):
            return _private_json({"error": "invalid_fleet"}, 400)

    form = QueryDict("", mutable=True)
    form.update(
        {
            "grant_id": str(grant_id),
            "driver_id": str(driver_id),
            "revision": str(revision),
            "action": action,
            "fleet": fleet,
        }
    )
    # Reuse drivers._update directly to keep locking, audit, and revocation identical.
    adapter = SimpleNamespace(
        POST=form,
        login_session=request.login_session,
        identity=request.identity,
    )
    status = drivers._update(adapter)
    if status == 400:
        return _private_json({"error": "invalid_change"}, 400)
    if status == 403:
        return _private_json({"error": "forbidden"}, 403)
    if status == 409:
        return _private_json({"error": "conflict"}, 409)
    if status != 200:
        return _private_json({"error": "invalid"}, status)

    updated = (
        drivers._drivers()
        .select_related("user", "driver", "driver__restaurant")
        .get(pk=driver_id)
    )
    driver = _driver_or_none(updated)
    target_restaurant = driver.restaurant if driver else None
    target_fleet = _fleet_summary(target_restaurant, _fleet_counts()) if driver else None
    return _private_json(
        {
            "item": _serialize_driver(updated, request.identity.pk),
            "action": action,
            "platform_enabled": bool(fleet_enabled("platform")),
            "merchant_enabled": bool(fleet_enabled("merchant")),
            "target_fleet": target_fleet,
        }
    )


@core.endpoint(access="platform", method=("GET", "POST"))
@transaction.atomic
def staff_drivers(request):
    """List driver roster grants or approve, reassign, and suspend drivers."""
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial
    if request.method == "GET":
        return _list_drivers(request)
    return _update_driver(request)


@core.endpoint(access="platform", method="GET")
@transaction.atomic
def staff_fleets(request):
    """Return platform and merchant fleet coverage and selected fleet associations."""
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial
    return _list_fleets(request)


urlpatterns = [
    path("staff/drivers", staff_drivers),
    path("staff/fleets", staff_fleets),
]
