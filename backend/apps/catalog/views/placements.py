import re
from uuid import UUID

from django.db import IntegrityError, transaction
from django.db.models import Max
from django.http import JsonResponse
from django.urls import path
from rest_framework.response import Response

from apps.accounts import audit, core

from ..models import MenuItem, Restaurant
from ..models.placements import HomePlacement
from ..selectors.discovery import coordinate
from ..selectors.listings import resolve_targets
from .catalog import CatalogView

_DEFAULT_LIMIT = 20
_MAX_LIMIT = 50
_MAX_ORDER = 2**31 - 1
_TARGET_TYPES = ("restaurant", "product")


def _parse_uuid(value):
    if not isinstance(value, str):
        return None
    try:
        return UUID(value)
    except ValueError:
        return None


def _parse_limit(raw_limit):
    if raw_limit is None:
        return _DEFAULT_LIMIT
    if not isinstance(raw_limit, str) or not re.fullmatch(r"[1-9][0-9]?", raw_limit):
        return None
    value = int(raw_limit)
    return value if value <= _MAX_LIMIT else None


def _serialize_placement(placement):
    return {
        "id": str(placement.pk),
        "target_type": placement.target_type,
        "target_id": str(placement.target_id),
        "sort_order": placement.sort_order,
    }


def _target_exists(target_type, target_id):
    if target_type == "restaurant":
        return Restaurant.objects.filter(pk=target_id).exists()
    return MenuItem.objects.filter(pk=target_id).exists()


class FeaturedDiscovery(CatalogView):
    """Public curated home screen listings resolved against live visibility and location."""

    @transaction.atomic
    def get(self, request):
        latitude = longitude = None
        raw_latitude = request.query_params.get("latitude")
        raw_longitude = request.query_params.get("longitude")
        if (raw_latitude is None) != (raw_longitude is None):
            return self.error(400, "invalid_location")
        if raw_latitude is not None:
            try:
                latitude = coordinate(raw_latitude, 90)
                longitude = coordinate(raw_longitude, 180)
            except ValueError:
                return self.error(400, "invalid_location")

        limit = _parse_limit(request.query_params.get("limit"))
        if limit is None:
            return self.error(400, "invalid_limit")

        placements = list(HomePlacement.objects.order_by("sort_order", "id"))
        if not placements:
            return Response({"items": []})

        keys = [(entry.target_type, entry.target_id) for entry in placements]
        resolved = resolve_targets(keys, latitude=latitude, longitude=longitude)
        items = [resolved[key] for key in keys if key in resolved][:limit]
        return Response({"items": items})


@core.endpoint(method=("GET", "POST"), access="platform")
@transaction.atomic
def manage_placements(request):
    denied = core.require_scope(request, "operations")
    if denied is not None:
        return denied

    if request.method == "GET":
        rows = HomePlacement.objects.order_by("sort_order", "id")
        return JsonResponse({"items": [_serialize_placement(row) for row in rows]})

    target_type = request.data.get("target_type")
    if target_type not in _TARGET_TYPES:
        return core.error("invalid_target_type", 400)

    target_id = _parse_uuid(request.data.get("target_id"))
    if target_id is None:
        return core.error("invalid_target_id", 400)

    if not _target_exists(target_type, target_id):
        return core.error("target_not_found", 404)

    raw_order = request.data.get("sort_order")
    if raw_order is None:
        current_max = HomePlacement.objects.aggregate(max_order=Max("sort_order"))["max_order"]
        sort_order = 0 if current_max is None else min(current_max + 10, _MAX_ORDER)
    elif type(raw_order) is int and 0 <= raw_order <= _MAX_ORDER:
        sort_order = raw_order
    else:
        return core.error("invalid_sort_order", 400)

    try:
        with transaction.atomic():
            placement = HomePlacement.objects.create(
                target_type=target_type,
                target_id=target_id,
                sort_order=sort_order,
            )
    except IntegrityError:
        return core.error("already_placed", 409)

    audit.record(
        request,
        "placement_add",
        restaurant_id=target_id if target_type == "restaurant" else None,
        after={"item_id": str(placement.pk), "priority": sort_order},
    )
    return JsonResponse(_serialize_placement(placement), status=201)


@core.endpoint(method="POST", access="platform")
@transaction.atomic
def reorder_placements(request):
    denied = core.require_scope(request, "operations")
    if denied is not None:
        return denied

    raw_ids = request.data.get("ids")
    if not isinstance(raw_ids, list) or not raw_ids:
        return core.error("invalid_order", 400)

    ordered_ids = []
    seen = set()
    for raw_id in raw_ids:
        parsed = _parse_uuid(raw_id)
        if parsed is None or parsed in seen:
            return core.error("invalid_order", 400)
        seen.add(parsed)
        ordered_ids.append(parsed)

    existing = {
        row.pk: row for row in HomePlacement.objects.select_for_update().filter(pk__in=ordered_ids)
    }
    if len(existing) != len(ordered_ids):
        return core.error("placement_not_found", 404)

    to_update = []
    for index, placement_id in enumerate(ordered_ids):
        row = existing[placement_id]
        if row.sort_order != index:
            row.sort_order = index
            to_update.append(row)
    if to_update:
        HomePlacement.objects.bulk_update(to_update, ["sort_order"])

    audit.record(request, "placement_order", after={"priority": len(ordered_ids)})
    rows = HomePlacement.objects.order_by("sort_order", "id")
    return JsonResponse({"items": [_serialize_placement(row) for row in rows]})


@core.endpoint(method="POST", access="platform")
@transaction.atomic
def delete_placement(request):
    denied = core.require_scope(request, "operations")
    if denied is not None:
        return denied

    placement_id = _parse_uuid(request.data.get("placement_id"))
    if placement_id is None or set(request.data) != {"placement_id", "grant_id"}:
        return core.error("invalid")
    placement = HomePlacement.objects.select_for_update().filter(pk=placement_id).first()
    if placement is None:
        return core.error("placement_not_found", 404)

    restaurant_id = placement.target_id if placement.target_type == "restaurant" else None
    placement.delete()
    audit.record(
        request,
        "placement_remove",
        restaurant_id=restaurant_id,
        before={"item_id": str(placement_id)},
    )
    return JsonResponse({"ok": True})


urlpatterns = [
    path("discovery/featured", FeaturedDiscovery.as_view(), name="listFeatured"),
    path("discovery/placements", manage_placements, name="managePlacements"),
    path("discovery/placements/order", reorder_placements, name="reorderPlacements"),
    path("discovery/placements/remove", delete_placement, name="deletePlacement"),
]
