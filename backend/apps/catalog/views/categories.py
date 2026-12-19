from uuid import UUID

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models import Max
from django.http import JsonResponse
from django.urls import path
from rest_framework.response import Response

from apps.accounts import audit, core

from ..models import MenuItem, Restaurant
from ..models.categories import CategoryAssignment, MarketplaceCategory
from ..selectors.discovery import coordinate
from ..selectors.listings import resolve_targets
from ..validators.catalog import validate_media_url, validate_slug
from .catalog import CatalogView

_MAX_ORDER = 2**31 - 1
_TARGET_TYPES = ("restaurant", "product")


def _parse_uuid(value):
    if not isinstance(value, str):
        return None
    try:
        return UUID(value)
    except ValueError:
        return None


def _clean_text(value):
    if not isinstance(value, str):
        return None
    trimmed = value.strip()
    return trimmed if trimmed else None


def _clean_slug(value):
    if not isinstance(value, str) or len(value) > 80:
        return None
    try:
        validate_slug(value)
    except ValidationError:
        return None
    return value


def _clean_image(value):
    if value is None or value == "":
        return None
    if not isinstance(value, str) or len(value) > 2048:
        raise ValueError("invalid_image_url")
    try:
        validate_media_url(value)
    except ValidationError as exc:
        raise ValueError("invalid_image_url") from exc
    return value


def _parse_order(raw_order, *, default=None):
    if raw_order is None:
        return default
    if type(raw_order) is int and 0 <= raw_order <= _MAX_ORDER:
        return raw_order
    raise ValueError("invalid_sort_order")


def _target_exists(target_type, target_id):
    if target_type == "restaurant":
        return Restaurant.objects.filter(pk=target_id).exists()
    return MenuItem.objects.filter(pk=target_id).exists()


def _serialize_assignment(assignment):
    return {
        "id": str(assignment.pk),
        "target_type": assignment.target_type,
        "target_id": str(assignment.target_id),
        "sort_order": assignment.sort_order,
    }


def _serialize_platform_category(category):
    return {
        "id": str(category.pk),
        "slug": category.slug,
        "name": {"ar": category.name_ar, "en": category.name_en},
        "image_url": category.image_url,
        "sort_order": category.sort_order,
        "assignments": [_serialize_assignment(a) for a in category.assignments.all()],
    }


class CategoryDiscovery(CatalogView):
    """Public platform-managed categories with live visible/serviceable listings."""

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

        requested_slug = request.query_params.get("slug")
        if requested_slug is not None:
            requested_slug = _clean_slug(requested_slug)
            if requested_slug is None:
                return self.error(400, "invalid_slug")

        queryset = MarketplaceCategory.objects.prefetch_related("assignments").order_by(
            "sort_order", "id"
        )
        if requested_slug is not None:
            queryset = queryset.filter(slug=requested_slug)

        categories = list(queryset)
        if not categories:
            if requested_slug is not None:
                return self.error(404, "category_not_found")
            return Response({"items": []})

        all_keys = {
            (assignment.target_type, assignment.target_id)
            for category in categories
            for assignment in category.assignments.all()
        }
        resolved = (
            resolve_targets(all_keys, latitude=latitude, longitude=longitude) if all_keys else {}
        )

        items = []
        for category in categories:
            visible_items = []
            for assignment in category.assignments.all():
                key = (assignment.target_type, assignment.target_id)
                if key in resolved:
                    visible_items.append(resolved[key])
            if not visible_items:
                continue
            items.append(
                {
                    "id": str(category.pk),
                    "slug": category.slug,
                    "name": {"ar": category.name_ar, "en": category.name_en},
                    "image_url": category.image_url,
                    "sort_order": category.sort_order,
                    "item_count": len(visible_items),
                    "items": visible_items,
                }
            )

        if requested_slug is not None and not items:
            return self.error(404, "category_not_found")
        return Response({"items": items})


@core.endpoint(method=("GET", "POST"), access="platform")
@transaction.atomic
def manage_categories(request):
    denied = core.require_scope(request, "operations")
    if denied is not None:
        return denied

    if request.method == "GET":
        rows = MarketplaceCategory.objects.prefetch_related("assignments").order_by(
            "sort_order", "id"
        )
        return JsonResponse({"items": [_serialize_platform_category(row) for row in rows]})

    slug = _clean_slug(request.data.get("slug"))
    if slug is None:
        return core.error("invalid_slug", 400)
    name_ar = _clean_text(request.data.get("name_ar"))
    name_en = _clean_text(request.data.get("name_en"))
    if name_ar is None or name_en is None:
        return core.error("invalid_name", 400)
    try:
        image_url = _clean_image(request.data.get("image_url"))
        current_max = MarketplaceCategory.objects.aggregate(max_order=Max("sort_order"))[
            "max_order"
        ]
        default_order = 0 if current_max is None else min(current_max + 10, _MAX_ORDER)
        sort_order = _parse_order(request.data.get("sort_order"), default=default_order)
    except ValueError as exc:
        return core.error(str(exc), 400)

    try:
        with transaction.atomic():
            category = MarketplaceCategory.objects.create(
                slug=slug,
                name_ar=name_ar,
                name_en=name_en,
                image_url=image_url,
                sort_order=sort_order,
            )
    except IntegrityError:
        return core.error("slug_taken", 409)

    audit.record(
        request,
        "category_create",
        after={"item_id": str(category.pk), "priority": sort_order},
    )
    return JsonResponse(_serialize_platform_category(category), status=201)


@core.endpoint(method="POST", access="platform")
@transaction.atomic
def update_category(request):
    denied = core.require_scope(request, "operations")
    if denied is not None:
        return denied

    category_id = _parse_uuid(request.data.get("category_id"))
    if category_id is None:
        return core.error("invalid_category_id", 400)

    category = MarketplaceCategory.objects.select_for_update().filter(pk=category_id).first()
    if category is None:
        return core.error("category_not_found", 404)

    fields = []
    if "slug" in request.data:
        slug = _clean_slug(request.data.get("slug"))
        if slug is None:
            return core.error("invalid_slug", 400)
        category.slug = slug
        fields.append("slug")
    if "name_ar" in request.data:
        name_ar = _clean_text(request.data.get("name_ar"))
        if name_ar is None:
            return core.error("invalid_name", 400)
        category.name_ar = name_ar
        fields.append("name_ar")
    if "name_en" in request.data:
        name_en = _clean_text(request.data.get("name_en"))
        if name_en is None:
            return core.error("invalid_name", 400)
        category.name_en = name_en
        fields.append("name_en")
    if "image_url" in request.data:
        try:
            category.image_url = _clean_image(request.data.get("image_url"))
        except ValueError as exc:
            return core.error(str(exc), 400)
        fields.append("image_url")
    if "sort_order" in request.data:
        try:
            category.sort_order = _parse_order(request.data.get("sort_order"))
        except ValueError as exc:
            return core.error(str(exc), 400)
        fields.append("sort_order")

    if fields:
        fields.append("updated_at")
        try:
            with transaction.atomic():
                category.save(update_fields=fields)
        except IntegrityError:
            return core.error("slug_taken", 409)

    audit.record(
        request,
        "category_update",
        after={"item_id": str(category.pk), "priority": category.sort_order},
    )
    return JsonResponse(_serialize_platform_category(category))


@core.endpoint(method="POST", access="platform")
@transaction.atomic
def delete_category(request):
    denied = core.require_scope(request, "operations")
    if denied is not None:
        return denied

    category_id = _parse_uuid(request.data.get("category_id"))
    if category_id is None:
        return core.error("invalid_category_id", 400)

    category = MarketplaceCategory.objects.select_for_update().filter(pk=category_id).first()
    if category is None:
        return core.error("category_not_found", 404)

    category.delete()
    audit.record(request, "category_delete", before={"item_id": str(category_id)})
    return JsonResponse({"ok": True})


@core.endpoint(method="POST", access="platform")
@transaction.atomic
def reorder_categories(request):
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
        row.pk: row
        for row in MarketplaceCategory.objects.select_for_update().filter(pk__in=ordered_ids)
    }
    if len(existing) != len(ordered_ids):
        return core.error("category_not_found", 404)

    to_update = []
    for index, category_id in enumerate(ordered_ids):
        row = existing[category_id]
        if row.sort_order != index:
            row.sort_order = index
            to_update.append(row)
    if to_update:
        MarketplaceCategory.objects.bulk_update(to_update, ["sort_order"])

    audit.record(request, "category_order", after={"priority": len(ordered_ids)})
    rows = MarketplaceCategory.objects.prefetch_related("assignments").order_by("sort_order", "id")
    return JsonResponse({"items": [_serialize_platform_category(row) for row in rows]})


@core.endpoint(method="POST", access="platform")
@transaction.atomic
def assign_target(request):
    denied = core.require_scope(request, "operations")
    if denied is not None:
        return denied

    category_id = _parse_uuid(request.data.get("category_id"))
    if category_id is None:
        return core.error("invalid_category_id", 400)
    category = MarketplaceCategory.objects.select_for_update().filter(pk=category_id).first()
    if category is None:
        return core.error("category_not_found", 404)

    target_type = request.data.get("target_type")
    if target_type not in _TARGET_TYPES:
        return core.error("invalid_target_type", 400)
    target_id = _parse_uuid(request.data.get("target_id"))
    if target_id is None:
        return core.error("invalid_target_id", 400)
    if not _target_exists(target_type, target_id):
        return core.error("target_not_found", 404)

    try:
        current_max = category.assignments.aggregate(max_order=Max("sort_order"))["max_order"]
        default_order = 0 if current_max is None else min(current_max + 10, _MAX_ORDER)
        sort_order = _parse_order(request.data.get("sort_order"), default=default_order)
    except ValueError as exc:
        return core.error(str(exc), 400)

    try:
        with transaction.atomic():
            assignment = CategoryAssignment.objects.create(
                category=category,
                target_type=target_type,
                target_id=target_id,
                sort_order=sort_order,
            )
    except IntegrityError:
        return core.error("already_assigned", 409)

    audit.record(
        request,
        "category_assign",
        restaurant_id=target_id if target_type == "restaurant" else None,
        after={"item_id": str(assignment.pk), "priority": sort_order},
    )
    return JsonResponse(_serialize_assignment(assignment), status=201)


@core.endpoint(method="POST", access="platform")
@transaction.atomic
def remove_assignment(request):
    denied = core.require_scope(request, "operations")
    if denied is not None:
        return denied

    category_id = _parse_uuid(request.data.get("category_id"))
    target_type = request.data.get("target_type")
    target_id = _parse_uuid(request.data.get("target_id"))
    if category_id is None or target_type not in _TARGET_TYPES or target_id is None:
        return core.error("invalid", 400)

    assignment = (
        CategoryAssignment.objects.select_for_update()
        .filter(category_id=category_id, target_type=target_type, target_id=target_id)
        .first()
    )
    if assignment is None:
        return core.error("assignment_not_found", 404)

    assignment_id = str(assignment.pk)
    assignment.delete()
    audit.record(
        request,
        "category_assign_remove",
        restaurant_id=target_id if target_type == "restaurant" else None,
        before={"item_id": assignment_id},
    )
    return JsonResponse({"ok": True})


@core.endpoint(method="POST", access="platform")
@transaction.atomic
def move_assignment(request):
    denied = core.require_scope(request, "operations")
    if denied is not None:
        return denied

    from_id = _parse_uuid(request.data.get("from_category_id"))
    to_id = _parse_uuid(request.data.get("to_category_id"))
    target_type = request.data.get("target_type")
    target_id = _parse_uuid(request.data.get("target_id"))
    if from_id is None or to_id is None or target_type not in _TARGET_TYPES or target_id is None:
        return core.error("invalid", 400)
    if from_id == to_id:
        return core.error("invalid", 400)

    to_category = MarketplaceCategory.objects.select_for_update().filter(pk=to_id).first()
    if to_category is None:
        return core.error("category_not_found", 404)

    assignment = (
        CategoryAssignment.objects.select_for_update()
        .filter(category_id=from_id, target_type=target_type, target_id=target_id)
        .first()
    )
    if assignment is None:
        return core.error("assignment_not_found", 404)

    try:
        current_max = to_category.assignments.aggregate(max_order=Max("sort_order"))["max_order"]
        default_order = 0 if current_max is None else min(current_max + 10, _MAX_ORDER)
        sort_order = _parse_order(request.data.get("sort_order"), default=default_order)
    except ValueError as exc:
        return core.error(str(exc), 400)

    try:
        with transaction.atomic():
            assignment.category = to_category
            assignment.sort_order = sort_order
            assignment.save(update_fields=["category", "sort_order"])
    except IntegrityError:
        return core.error("already_assigned", 409)

    audit.record(
        request,
        "category_assign_move",
        restaurant_id=target_id if target_type == "restaurant" else None,
        after={"item_id": str(assignment.pk), "priority": sort_order},
    )
    return JsonResponse(_serialize_assignment(assignment))


@core.endpoint(method="POST", access="platform")
@transaction.atomic
def reorder_assignments(request):
    denied = core.require_scope(request, "operations")
    if denied is not None:
        return denied

    category_id = _parse_uuid(request.data.get("category_id"))
    if category_id is None:
        return core.error("invalid_category_id", 400)
    category = MarketplaceCategory.objects.select_for_update().filter(pk=category_id).first()
    if category is None:
        return core.error("category_not_found", 404)

    raw_ids = request.data.get("assignment_ids")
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
        row.pk: row
        for row in CategoryAssignment.objects.select_for_update().filter(
            category=category, pk__in=ordered_ids
        )
    }
    if len(existing) != len(ordered_ids):
        return core.error("assignment_not_found", 404)

    to_update = []
    for index, assignment_id in enumerate(ordered_ids):
        row = existing[assignment_id]
        if row.sort_order != index:
            row.sort_order = index
            to_update.append(row)
    if to_update:
        CategoryAssignment.objects.bulk_update(to_update, ["sort_order"])

    audit.record(request, "category_assign_order", after={"priority": len(ordered_ids)})
    rows = category.assignments.order_by("sort_order", "id")
    return JsonResponse({"items": [_serialize_assignment(row) for row in rows]})


urlpatterns = [
    path("discovery/categories", CategoryDiscovery.as_view(), name="listDiscoveryCategories"),
    path("platform/categories", manage_categories, name="manageCategories"),
    path("platform/categories/update", update_category, name="updateCategory"),
    path("platform/categories/delete", delete_category, name="deleteCategory"),
    path("platform/categories/order", reorder_categories, name="reorderCategories"),
    path("platform/categories/assignments", assign_target, name="assignCategoryTarget"),
    path("platform/categories/assignments/remove", remove_assignment, name="removeCategoryTarget"),
    path("platform/categories/assignments/move", move_assignment, name="moveCategoryTarget"),
    path(
        "platform/categories/assignments/order",
        reorder_assignments,
        name="reorderCategoryAssignments",
    ),
]
