"""Operating controls are independent of draft menu publication."""

from uuid import UUID

from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.urls import path

from apps.catalog.models import OrderingPause, ServiceHours, SoldOut
from apps.catalog.services.availability import valid_hours, visible_items

from .audit import record
from .core import endpoint, error, require_scope


@endpoint(method=("GET", "POST"), access="restaurant")
@transaction.atomic
def stock(request):
    denied = require_scope(request, "kitchen")
    if denied is not None:
        return denied
    restaurant = request.login_session.grant.restaurant
    items = visible_items(restaurant)
    if request.method == "POST":
        data = request.data
        if (
            request.GET
            or set(data) != {"grant_id", "item_id", "in_stock"}
            or not isinstance(data["in_stock"], bool)
            or not isinstance(data["item_id"], str)
        ):
            return error("invalid")
        try:
            item_id = UUID(data["item_id"])
        except ValueError:
            return error("invalid")
        if not items.select_for_update().filter(pk=item_id).exists():
            return error("not_found", 404)
        if data["in_stock"]:
            SoldOut.objects.filter(item_id=item_id).delete()
        else:
            try:
                SoldOut.objects.get_or_create(item_id=item_id)
            except IntegrityError:
                # Another cook can insert a hold after this transaction's snapshot.
                return error("retry", 409)
        record(
            request,
            "restock" if data["in_stock"] else "sold_out",
            restaurant_id=restaurant.pk,
            after={"item_id": str(item_id)},
        )
    elif set(request.GET) != {"grant_id"}:
        return error("invalid")
    return JsonResponse(
        {
            "items": [
                {
                    "id": item.pk,
                    "name": {"ar": item.name_ar, "en": item.name_en},
                    "in_stock": not hasattr(item, "soldout"),
                }
                for item in items.select_related("soldout")
            ]
        }
    )


@endpoint(method=("GET", "POST"), access="restaurant")
@transaction.atomic
def hours(request):
    denied = require_scope(request, "owner")
    if denied is not None:
        return denied
    restaurant = request.login_session.grant.restaurant
    schedule = ServiceHours.objects.select_for_update().filter(restaurant=restaurant).first()
    if schedule is None:
        schedule = ServiceHours(
            restaurant=restaurant,
            revision=0,
            timezone="UTC",
            weekly=[{"start": "00:00", "end": "00:00"}] * 7,
        )
    if request.method == "POST":
        data = request.data
        if (
            request.GET
            or set(data) != {"grant_id", "revision", "timezone", "weekly", "exceptions"}
            or type(data["revision"]) is not int
            or not valid_hours(data["timezone"], data["weekly"], data["exceptions"])
        ):
            return error("invalid")
        if schedule.revision != data["revision"]:
            return error("stale_revision", 409)
        schedule.timezone = data["timezone"]
        schedule.weekly = data["weekly"]
        schedule.exceptions = data["exceptions"]
        schedule.revision += 1
        try:
            schedule.save(force_insert=schedule.revision == 1)
        except IntegrityError:
            return error("stale_revision", 409)
        record(request, "hours", restaurant_id=restaurant.pk, after={"revision": schedule.revision})
    elif set(request.GET) != {"grant_id"}:
        return error("invalid")
    return JsonResponse(
        {
            "revision": schedule.revision,
            "timezone": schedule.timezone,
            "weekly": schedule.weekly,
            "exceptions": schedule.exceptions,
        }
    )


@endpoint(method=("GET", "POST"), access="restaurant")
@transaction.atomic
def pause(request):
    denied = require_scope(request, "owner")
    if denied is not None:
        return denied
    restaurant_id = request.login_session.grant.restaurant_id
    pauses = OrderingPause.objects.filter(restaurant_id=restaurant_id)
    if request.method == "POST":
        data = request.data
        if (
            request.GET
            or set(data) != {"grant_id", "paused"}
            or not isinstance(data["paused"], bool)
        ):
            return error("invalid")
        if data["paused"]:
            try:
                OrderingPause.objects.get_or_create(restaurant_id=restaurant_id)
            except IntegrityError:
                return error("retry", 409)
        else:
            pauses.delete()
        record(request, "pause" if data["paused"] else "resume", restaurant_id=restaurant_id)
    elif set(request.GET) != {"grant_id"}:
        return error("invalid")
    return JsonResponse({"paused": pauses.exists()})


urlpatterns = [
    path("workspace/stock", stock),
    path("workspace/hours", hours),
    path("workspace/pause", pause),
]
