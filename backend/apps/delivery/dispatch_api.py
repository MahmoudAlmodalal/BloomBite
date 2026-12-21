"""Browser-only JSON APIs for platform dispatch and delivery zone management."""

from functools import wraps
from uuid import UUID

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import Prefetch, Q
from django.http import JsonResponse
from django.urls import path
from django.views.decorators.csrf import csrf_exempt

from apps.accounts import core
from apps.accounts.console import console_denial
from apps.catalog.models import Restaurant
from apps.orders.dispatch import _driver_label, _queue
from apps.orders.models import Order, Trip, TripOffer
from apps.orders.offers import dispatch_action

from .console import save_zone
from .models import MODES, DeliveryZone, fleet_enabled

_DISPATCH_QUERY_KEYS = frozenset({"status", "q"})
_DISPATCH_STATUSES = frozenset({"", "unassigned", "offered", "assigned", "ready"})
_DISPATCH_ACTIONS = frozenset({"offer", "withdraw", "release", "reassign"})
_ZONES_QUERY_KEYS = frozenset({"restaurant_id", "q"})
_ZONE_BASE_KEYS = frozenset(
    {"grant_id", "restaurant_id", "name", "priority", "enabled", "south", "north", "west", "east", "options"}
)
_ZONE_OPTIONAL_KEYS = frozenset({"zone_id", "revision"})
_ZONE_OPTION_KEYS = frozenset({"enabled", "fee", "minimum_subtotal", "currency"})
_MAX_QUERY_LEN = 80
_MAX_IN_PROGRESS = 50
_MAX_RESTAURANTS = 100


def _private_json(payload: dict, status: int = 200) -> JsonResponse:
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    response["X-Content-Type-Options"] = "nosniff"
    return response


def _json_csrf_403(view):
    """Convert non-JSON CSRF 403 responses from core.endpoint's csrf_protect into private JSON."""

    @csrf_exempt
    @wraps(view)
    def wrapped(request):
        response = view(request)
        content_type = response.get("Content-Type", "").split(";", 1)[0].strip().lower()
        if response.status_code == 403 and content_type != "application/json":
            return _private_json({"error": "csrf_failed"}, 403)
        return response

    return wrapped


def _is_int(value: object) -> bool:
    return type(value) is int


def _parse_single_query(request, allowed: frozenset[str]) -> dict[str, str] | None:
    if set(request.GET) - allowed:
        return None
    parsed: dict[str, str] = {}
    for key in request.GET:
        values = request.GET.getlist(key)
        if len(values) != 1:
            return None
        parsed[key] = values[0]
    return parsed


def _serialize_dispatch_payload(grant_id: int, *, status_filter: str = "", query: str = "") -> dict:
    queue = _queue("platform")
    trip_ids = [row["id"] for row in queue["trips"]]
    meta_by_id = {
        row.pk: row
        for row in Trip.objects.filter(pk__in=trip_ids)
        .select_related("order")
        .only("id", "status", "created_at", "order_id", "order__delivery_status")
    }
    needle = query.strip().lower()
    trips = []
    for row in queue["trips"]:
        meta = meta_by_id.get(row["id"])
        if meta is None:
            continue
        offers = [
            {
                "id": str(offer["id"]),
                "driver_id": offer["driver_id"],
                "label": offer["label"],
                "status": offer["status"],
                "expires_at": offer["expires_at"].isoformat(),
            }
            for offer in row.get("offers", ())
        ]
        assignment = str(row["assignment"]) if row.get("assignment") else None
        if status_filter == "unassigned" and (assignment or offers):
            continue
        if status_filter == "offered" and (assignment or not offers):
            continue
        if status_filter == "assigned" and not assignment:
            continue
        if status_filter == "ready" and row["order_status"] != "ready":
            continue
        if needle:
            rest_name = row.get("restaurant_name") or {}
            haystack = " ".join(
                (
                    row["reference"],
                    row.get("restaurant_slug", ""),
                    str(rest_name.get("en", "")),
                    str(rest_name.get("ar", "")),
                )
            ).lower()
            if needle not in haystack:
                continue
        trips.append(
            {
                "id": str(row["id"]),
                "order_id": str(meta.order_id),
                "reference": row["reference"],
                "order_status": row["order_status"],
                "delivery_status": meta.order.delivery_status,
                "trip_status": meta.status,
                "prep_time_minutes": row["prep_time_minutes"],
                "restaurant_name": row.get("restaurant_name") or {},
                "restaurant_slug": row.get("restaurant_slug", ""),
                "created_at": meta.created_at.isoformat(),
                "offers": offers,
                "assignment": assignment,
            }
        )

    assigned_offers = (
        TripOffer.objects.filter(status=TripOffer.Status.ASSIGNED)
        .select_related("driver__grant__user")
        .only("trip_id", "driver_id", "delivery_attempt", "driver__grant__user__name")
    )
    active_orders = (
        Order.objects.filter(
            order_status__in=("out_for_delivery", "delivery_review"),
            delivery_status="picked_up",
            fulfillment_mode="platform",
        )
        .select_related("trip")
        .prefetch_related(Prefetch("trip__offers", queryset=assigned_offers, to_attr="assigned"))
        .only(
            "id",
            "reference",
            "order_status",
            "delivery_status",
            "restaurant_name",
            "restaurant_slug",
            "updated_at",
            "trip__id",
            "trip__status",
        )
        .order_by("-updated_at", "id")[:_MAX_IN_PROGRESS]
    )
    in_progress = []
    for order in active_orders:
        trip = getattr(order, "trip", None)
        if trip is None:
            continue
        if needle:
            rest_name = order.restaurant_name or {}
            haystack = " ".join(
                (
                    order.reference,
                    order.restaurant_slug,
                    str(rest_name.get("en", "")),
                    str(rest_name.get("ar", "")),
                )
            ).lower()
            if needle not in haystack:
                continue
        current = trip.assigned[0] if getattr(trip, "assigned", None) else None
        in_progress.append(
            {
                "id": str(trip.pk),
                "order_id": str(order.pk),
                "reference": order.reference,
                "order_status": order.order_status,
                "delivery_status": order.delivery_status,
                "trip_status": trip.status,
                "restaurant_name": order.restaurant_name or {},
                "restaurant_slug": order.restaurant_slug,
                "driver_id": current.driver_id if current else None,
                "driver_label": _driver_label(current.driver) if current else None,
                "offer_id": str(current.pk) if current else None,
                "delivery_attempt": current.delivery_attempt if current else None,
                "updated_at": order.updated_at.isoformat(),
            }
        )

    return {
        "current_grant_id": grant_id,
        "platform_enabled": True,
        "status": status_filter,
        "q": query,
        "trips": trips,
        "in_progress": in_progress,
        "drivers": queue["drivers"],
        "links": {
            "legacy_dispatch_href": "/api/v1/staff/console/dispatch",
            "drivers_href": "/api/v1/staff/console/drivers",
            "orders_href": "/admin/orders",
        },
    }


def _validate_dispatch_post(data: object) -> tuple[str, str] | None:
    if not isinstance(data, dict):
        return None
    action = data.get("action")
    if not isinstance(action, str) or action not in _DISPATCH_ACTIONS:
        return None
    required = {"grant_id", "trip_id", "action"}
    if action in ("offer", "reassign"):
        required.add("driver_id")
    if action in ("release", "reassign", "withdraw"):
        required.add("offer_id")
    if set(data) != required:
        return None
    if not _is_int(data["grant_id"]) or data["grant_id"] <= 0:
        return None
    if not isinstance(data["trip_id"], str):
        return None
    if "driver_id" in required and (not _is_int(data["driver_id"]) or data["driver_id"] <= 0):
        return None
    if "offer_id" in required and not isinstance(data["offer_id"], str):
        return None
    return action, data["trip_id"]


@_json_csrf_403
@core.endpoint(method=("GET", "POST"), access="platform")
@transaction.atomic
def staff_dispatch(request):
    """JSON API mirroring platform_dispatch with live pre-pickup and in-progress tracking."""
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial
    if not fleet_enabled("platform"):
        return _private_json({"error": "dispatch_disabled"}, 403)

    if request.method == "GET":
        params = _parse_single_query(request, _DISPATCH_QUERY_KEYS)
        if params is None:
            return _private_json({"error": "invalid_query"}, 400)
        status_filter = params.get("status", "")
        if status_filter not in _DISPATCH_STATUSES:
            return _private_json({"error": "invalid_status"}, 400)
        query = params.get("q", "")
        if len(query) > _MAX_QUERY_LEN:
            return _private_json({"error": "invalid_query"}, 400)
        return _private_json(
            _serialize_dispatch_payload(
                request.login_session.grant_id, status_filter=status_filter, query=query
            )
        )

    if request.GET or request.content_type != "application/json":
        return _private_json({"error": "invalid"}, 400)
    validated = _validate_dispatch_post(request.data)
    if validated is None:
        return _private_json({"error": "invalid"}, 400)
    action, trip_id = validated

    try:
        with transaction.atomic():
            status = dispatch_action(request, "platform")
    except IntegrityError:
        return _private_json({"error": "dispatch_conflict"}, 409)

    if status == 400:
        return _private_json({"error": "invalid"}, 400)
    if status == 404:
        return _private_json({"error": "trip_not_found"}, 404)
    if status == 409:
        return _private_json({"error": "dispatch_conflict"}, 409)

    payload = _serialize_dispatch_payload(request.login_session.grant_id)
    refreshed_trip = next((item for item in payload["trips"] if item["id"] == trip_id), None)
    return _private_json({"ok": True, "action": action, "trip_id": trip_id, "trip": refreshed_trip, **payload})


def _serialize_restaurant_ref(restaurant: Restaurant) -> dict:
    return {
        "id": str(restaurant.pk),
        "slug": restaurant.slug,
        "name_en": restaurant.name_en,
        "name_ar": restaurant.name_ar,
    }


def _serialize_zone(zone: DeliveryZone) -> dict:
    saved = {option.mode: option for option in zone.options.all()}
    default_currency = settings.CATALOG_CURRENCIES[0] if settings.CATALOG_CURRENCIES else "ILS"
    options = {}
    for mode in MODES:
        option = saved.get(mode)
        if option is not None:
            options[mode] = {
                "enabled": bool(option.enabled),
                "fee": f"{option.fee:.2f}",
                "minimum_subtotal": f"{option.minimum_subtotal:.2f}",
                "currency": option.currency,
            }
        else:
            options[mode] = {
                "enabled": False,
                "fee": "",
                "minimum_subtotal": "",
                "currency": default_currency,
            }
    return {
        "id": zone.pk,
        "restaurant_id": str(zone.restaurant_id),
        "name": zone.name,
        "priority": zone.priority,
        "enabled": bool(zone.enabled),
        "selected_mode": zone.selected_mode,
        "revision": zone.revision,
        "south": f"{zone.south:.6f}",
        "north": f"{zone.north:.6f}",
        "west": f"{zone.west:.6f}",
        "east": f"{zone.east:.6f}",
        "options": options,
    }


def _serialize_zones_payload(
    grant_id: int, restaurant: Restaurant | None, *, query: str = ""
) -> dict:
    restaurants_qs = Restaurant.objects.only("id", "slug", "name_en", "name_ar").order_by("slug")
    needle = query.strip()
    if needle:
        restaurants_qs = restaurants_qs.filter(
            Q(slug__icontains=needle)
            | Q(name_en__icontains=needle)
            | Q(name_ar__icontains=needle)
        )
    zones = []
    if restaurant is not None:
        zones = [
            _serialize_zone(zone)
            for zone in DeliveryZone.objects.filter(restaurant=restaurant).prefetch_related("options")
        ]
    return {
        "current_grant_id": grant_id,
        "q": query,
        "restaurant": _serialize_restaurant_ref(restaurant) if restaurant else None,
        "zones": zones,
        "restaurants": [_serialize_restaurant_ref(item) for item in restaurants_qs[:_MAX_RESTAURANTS]],
        "currencies": list(settings.CATALOG_CURRENCIES),
        "links": {
            "legacy_delivery_href": (
                f"/api/v1/staff/console/delivery?restaurant_id={restaurant.pk}"
                if restaurant
                else None
            ),
            "restaurant_href": f"/admin/restaurants/{restaurant.pk}" if restaurant else None,
        },
    }


def _zone_form_data(data: object, restaurant_id: UUID) -> tuple[dict[str, str], int | None] | None:
    if not isinstance(data, dict):
        return None
    keys = set(data)
    if not _ZONE_BASE_KEYS.issubset(keys) or keys - (_ZONE_BASE_KEYS | _ZONE_OPTIONAL_KEYS):
        return None
    has_zone_id = "zone_id" in keys
    has_revision = "revision" in keys
    if has_zone_id != has_revision:
        return None
    if not _is_int(data["grant_id"]) or data["grant_id"] <= 0:
        return None
    if not isinstance(data["name"], str):
        return None
    if not _is_int(data["priority"]) or data["priority"] < 0:
        return None
    if type(data["enabled"]) is not bool:
        return None
    for coord in ("south", "north", "west", "east"):
        if not isinstance(data[coord], str):
            return None
    zone_id = None
    if has_zone_id:
        if (
            not _is_int(data["zone_id"])
            or data["zone_id"] <= 0
            or not _is_int(data["revision"])
            or data["revision"] <= 0
        ):
            return None
        zone_id = data["zone_id"]
    options = data["options"]
    if not isinstance(options, dict) or set(options) != set(MODES):
        return None
    form_data: dict[str, str] = {
        "grant_id": str(data["grant_id"]),
        "restaurant_id": str(restaurant_id),
        "name": data["name"],
        "priority": str(data["priority"]),
        "south": data["south"],
        "north": data["north"],
        "west": data["west"],
        "east": data["east"],
    }
    if data["enabled"]:
        form_data["enabled"] = "on"
    if has_zone_id:
        form_data["zone_id"] = str(zone_id)
        form_data["revision"] = str(data["revision"])
    for mode in MODES:
        opt = options[mode]
        if not isinstance(opt, dict) or "enabled" not in opt or set(opt) - _ZONE_OPTION_KEYS:
            return None
        if type(opt["enabled"]) is not bool:
            return None
        if opt["enabled"]:
            form_data[f"{mode}-enabled"] = "on"
        for field in ("fee", "minimum_subtotal", "currency"):
            value = opt.get(field, "")
            if not isinstance(value, str):
                return None
            form_data[f"{mode}-{field}"] = value
    return form_data, zone_id


@_json_csrf_403
@core.endpoint(method=("GET", "POST"), access="platform")
@transaction.atomic
def staff_delivery_zones(request):
    """JSON API reusing apps.delivery.console.save_zone for platform delivery zones."""
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial

    if request.method == "GET":
        params = _parse_single_query(request, _ZONES_QUERY_KEYS)
        if params is None:
            return _private_json({"error": "invalid_query"}, 400)
        query = params.get("q", "")
        if len(query) > _MAX_QUERY_LEN:
            return _private_json({"error": "invalid_query"}, 400)
        restaurant = None
        if "restaurant_id" in params and params["restaurant_id"] != "":
            try:
                restaurant = Restaurant.objects.get(pk=UUID(params["restaurant_id"]))
            except (ValueError, Restaurant.DoesNotExist):
                return _private_json({"error": "restaurant_not_found"}, 404)
        return _private_json(
            _serialize_zones_payload(request.login_session.grant_id, restaurant, query=query)
        )

    if request.GET or request.content_type != "application/json":
        return _private_json({"error": "invalid"}, 400)
    raw_restaurant_id = request.data.get("restaurant_id")
    if not isinstance(raw_restaurant_id, str):
        return _private_json({"error": "invalid"}, 400)
    try:
        restaurant = Restaurant.objects.get(pk=UUID(raw_restaurant_id))
    except (ValueError, Restaurant.DoesNotExist):
        return _private_json({"error": "restaurant_not_found"}, 404)

    parsed = _zone_form_data(request.data, restaurant.pk)
    if parsed is None:
        return _private_json({"error": "invalid"}, 400)
    form_data, zone_id = parsed

    zone = DeliveryZone(restaurant=restaurant)
    if zone_id is not None:
        try:
            zone = DeliveryZone.objects.select_for_update().get(restaurant=restaurant, pk=zone_id)
        except DeliveryZone.DoesNotExist:
            return _private_json({"error": "zone_not_found"}, 404)

    status, duplicate = save_zone(request, zone, form_data)
    if status == 400:
        return _private_json({"error": "invalid"}, 400)
    if status == 409:
        return _private_json(
            {"error": "duplicate_priority" if duplicate else "zone_changed"}, 409
        )

    saved_zone = DeliveryZone.objects.prefetch_related("options").get(pk=zone.pk)
    payload = _serialize_zones_payload(request.login_session.grant_id, restaurant)
    return _private_json({"ok": True, "zone": _serialize_zone(saved_zone), **payload})


urlpatterns = [
    path("staff/dispatch", staff_dispatch),
    path("staff/delivery-zones", staff_delivery_zones),
]
