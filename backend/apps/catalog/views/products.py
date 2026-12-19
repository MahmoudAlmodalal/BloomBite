import json
from hashlib import sha256

from django.db import transaction
from rest_framework.exceptions import ParseError, UnsupportedMediaType
from rest_framework.parsers import JSONParser
from rest_framework.response import Response

from ..models import MenuItem, Restaurant
from ..selectors.restaurants import published_items, visible_restaurants
from ..serializers.catalog import ItemSerializer
from ..services.availability import availability
from ..services.choices import calculate
from .catalog import CatalogView


def published_item(restaurant_id, item_id):
    return (
        published_items()
        .select_related("section__restaurant")
        .get(pk=item_id, section__restaurant_id=restaurant_id)
    )


class MenuAvailability(CatalogView):
    @transaction.atomic
    def get(self, request, restaurant_id):
        try:
            restaurant = visible_restaurants().get(pk=restaurant_id)
        except Restaurant.DoesNotExist:
            return self.error(404, "restaurant_not_found")
        return Response(availability(restaurant))


class ProductDetail(CatalogView):
    @transaction.atomic
    def get(self, request, restaurant_id, item_id):
        try:
            item = published_item(restaurant_id, item_id)
        except MenuItem.DoesNotExist:
            return self.error(404, "product_not_found")
        status = availability(item.section.restaurant)
        product = {
            **ItemSerializer(item).data,
            "restaurant_id": str(restaurant_id),
            "groups": item.groups,
            "availability": {
                "open": status["open"],
                "paused": status["paused"],
                "in_stock": str(item_id) not in status["sold_out"],
            },
        }
        product["revision"] = sha256(json.dumps(product, sort_keys=True).encode()).hexdigest()
        return Response(product)


class CalculateProduct(CatalogView):
    parser_classes = (JSONParser,)

    def post(self, request, restaurant_id, item_id):
        try:
            item = published_item(restaurant_id, item_id)
        except MenuItem.DoesNotExist:
            return self.error(404, "product_not_found")
        try:
            amount = calculate(item, request.data)
        except UnsupportedMediaType:
            return self.error(415, "unsupported_media_type")
        except (ValueError, ParseError):
            return self.error(400, "invalid_selection")
        return Response({"amount": format(amount, ".2f"), "currency": item.currency})
