"""Bounded, paginated JSON read API for platform restaurant onboarding review."""

import math
import re

from django.db.models import Case, Value, When
from django.http import JsonResponse
from django.urls import path
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_exempt

from apps.catalog.models import Restaurant
from apps.catalog.services.onboarding import profile_data
from apps.catalog.validators.catalog import SLUG_PATTERN

from . import core
from .console import STATES, WARNINGS, console_denial

DEFAULT_PAGE_SIZE = 30
MAX_PAGE_SIZE = 50
MAX_PAGE = 10_000
_ALLOWED_QUEUE_PARAMS = frozenset({"state", "slug", "page", "page_size"})


def _parse_positive_int(raw: str, *, default: int, minimum: int, maximum: int) -> int | None:
    if raw == "":
        return default
    if not raw.isascii() or not raw.isdigit():
        return None
    if len(raw) > 9:
        return None
    value = int(raw)
    if value < minimum or value > maximum:
        return None
    return value


def _iso_utc(dt) -> str:
    return dt.isoformat().replace("+00:00", "Z")


def _private_json(payload: dict, status: int = 200) -> JsonResponse:
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


@core.endpoint(method="GET", access="platform")
def restaurants_queue(request):
    """Return a bounded, filtered, server-paginated onboarding review queue."""
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial

    if set(request.GET) - _ALLOWED_QUEUE_PARAMS:
        return core.error("invalid_query", 400)
    for key in request.GET:
        if len(request.GET.getlist(key)) != 1:
            return core.error("invalid_query", 400)

    state = request.GET.get("state", "")
    if state != "" and state not in STATES:
        return core.error("invalid_state", 400)

    page = _parse_positive_int(
        request.GET.get("page", ""), default=1, minimum=1, maximum=MAX_PAGE
    )
    if page is None:
        return core.error("invalid_page", 400)

    page_size = _parse_positive_int(
        request.GET.get("page_size", ""),
        default=DEFAULT_PAGE_SIZE,
        minimum=1,
        maximum=MAX_PAGE_SIZE,
    )
    if page_size is None:
        return core.error("invalid_page_size", 400)

    queryset = (
        Restaurant.objects.select_related("application")
        .annotate(
            review_state=Case(
                When(application__isnull=False, then="application__state"),
                When(is_visible=True, then=Value("approved")),
                default=Value("draft"),
            ),
        )
        .order_by(
            Case(When(review_state="submitted", then=0), default=1),
            "application__updated_at",
            "id",
        )
    )
    if state:
        queryset = queryset.filter(review_state=state)
    if "slug" in request.GET:
        slug = request.GET["slug"]
        if len(slug) > 80 or not re.fullmatch(SLUG_PATTERN, slug):
            return core.error("invalid_query", 400)
        queryset = queryset.filter(slug=slug)

    total_count = queryset.count()
    total_pages = math.ceil(total_count / page_size) if total_count > 0 else 0
    offset = (page - 1) * page_size
    rows = list(queryset[offset : offset + page_size]) if offset < total_count else []

    locale = 0 if request.identity.language == "en" else 1
    items = []
    for restaurant in rows:
        application = getattr(restaurant, "application", None)
        name_en = application.name_en if application else restaurant.name_en
        name_ar = application.name_ar if application else restaurant.name_ar
        title = (name_en if locale == 0 else name_ar) or restaurant.slug
        updated_at = application.updated_at if application else restaurant.updated_at
        items.append(
            {
                "id": str(restaurant.pk),
                "slug": restaurant.slug,
                "name_en": name_en,
                "name_ar": name_ar,
                "title": title,
                "state": restaurant.review_state,
                "state_label": STATES[restaurant.review_state][locale],
                "published": bool(restaurant.is_visible),
                "suspended": bool(restaurant.suspended),
                "updated_at": _iso_utc(updated_at),
            }
        )

    return _private_json(
        {
            "items": items,
            "page": page,
            "page_size": page_size,
            "total_count": total_count,
            "total_pages": total_pages,
            "has_next": total_pages > 0 and page < total_pages,
            "has_previous": page > 1 and total_count > 0,
            "state": state,
            "states": [{"value": key, "label": label[locale]} for key, label in STATES.items()],
        }
    )


@core.endpoint(method="GET", access="platform")
def _restaurant_detail_dispatch(request):
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial
    if request.GET:
        return core.error("invalid_query", 400)

    restaurant = (
        Restaurant.objects.select_related("application")
        .filter(pk=request._restaurant_id)
        .first()
    )
    if restaurant is None:
        return core.error("not_found", 404)

    return _private_json(restaurant_detail_payload(restaurant, request))


def restaurant_detail_payload(restaurant, request):
    locale = 0 if request.identity.language == "en" else 1
    application = getattr(restaurant, "application", None)
    updated_at = application.updated_at if application else restaurant.updated_at
    owners = (
        restaurant.grant_set.active_members()
        .select_related("user")
        .filter(member_role="owner")
        .only("id", "revision", "user__email")
        .order_by("id")
    )
    profile = profile_data(restaurant, has_owner=bool(owners))
    title = (profile["name_en"] if locale == 0 else profile["name_ar"]) or restaurant.slug
    return (
        {
            "id": profile["id"],
            "slug": profile["slug"],
            "title": title,
            "state": profile["state"],
            "state_label": STATES[profile["state"]][locale],
            "revision": profile["revision"],
            "published": bool(profile["published"]),
            "suspended": bool(profile["suspended"]),
            "pending_publication": bool(profile["pending_publication"]),
            "reason": profile["reason"],
            "warnings": [{"code": key, "label": WARNINGS[key][locale]} for key in profile["warnings"]],
            "name_en": profile["name_en"],
            "name_ar": profile["name_ar"],
            "description_en": profile["description_en"],
            "description_ar": profile["description_ar"],
            "email": profile["email"],
            "phone": profile["phone"],
            "updated_at": _iso_utc(updated_at),
            "owners": [
                {
                    "id": owner.pk,
                    "revision": owner.revision,
                    "email": owner.user.email,
                }
                for owner in owners
            ],
            "service_links": {
                "delivery_href": f"/api/v1/staff/console/delivery?restaurant_id={restaurant.pk}",
                "drivers_href": f"/api/v1/staff/console/drivers?fleet={restaurant.pk}",
                "legacy_detail_href": f"/api/v1/staff/console?restaurant_id={restaurant.pk}",
            },
        }
    )


@csrf_exempt
@never_cache
def restaurant_detail(request, restaurant_id):
    """Return authorized onboarding profile, warnings, and active owners for one restaurant."""
    request._restaurant_id = restaurant_id
    return _restaurant_detail_dispatch(request)


urlpatterns = [
    path("staff/restaurants", restaurants_queue),
    path("staff/restaurants/<uuid:restaurant_id>", restaurant_detail),
]
