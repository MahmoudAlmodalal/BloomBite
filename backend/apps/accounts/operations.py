"""Immediate stock changes are independent of draft menu publication."""

from uuid import UUID

from django.db import transaction
from django.http import JsonResponse
from django.urls import path

from apps.catalog.models import SoldOut
from apps.catalog.services.availability import visible_items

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
            SoldOut.objects.get_or_create(item_id=item_id)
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


urlpatterns = [path("workspace/stock", stock)]
