from django.conf import settings
from django.db.models import F

from apps.delivery.models import DeliveryOption
from apps.rollout.policy import current, serves_area, unrestricted_local

from ..models import MenuItem, SoldOut
from ..services.availability import is_open
from .restaurants import visible_restaurants


def serviceable_restaurant_ids(latitude, longitude, restaurant_ids, *, customer=None):
    if not restaurant_ids:
        return set()
    options = DeliveryOption.objects.available().filter(
        zone__restaurant_id__in=restaurant_ids,
        mode=F("zone__selected_mode"),
        zone__south__lte=latitude,
        zone__north__gte=latitude,
        zone__west__lte=longitude,
        zone__east__gte=longitude,
    )
    if unrestricted_local():
        return set(options.values_list("zone__restaurant_id", flat=True).distinct())
    if not settings.PILOT_APPROVED:
        return set()
    policy = current()
    if not policy.orders:
        return set()
    # Match DeliveryOptions.for_point before applying the policy. An approved
    # lower priority option cannot substitute for an unapproved checkout zone.
    winners = (
        options.select_related("zone")
        .order_by("zone__restaurant_id", "-zone__priority")
        .distinct("zone__restaurant_id")
    )
    return {opt.zone.restaurant_id for opt in winners if serves_area(opt, customer, policy=policy)}


def serialize_restaurant_target(restaurant, *, opened, paused):
    return {
        "type": "restaurant",
        "id": str(restaurant.pk),
        "slug": restaurant.slug,
        "name": {"ar": restaurant.name_ar, "en": restaurant.name_en},
        "description": {
            "ar": restaurant.description_ar,
            "en": restaurant.description_en,
        },
        "image_url": restaurant.cover_url,
        "availability": {"open": opened, "paused": paused},
    }


def serialize_product_target(restaurant, item, *, opened, paused, in_stock):
    return {
        "type": "product",
        "id": str(item.pk),
        "restaurant": {
            "id": str(restaurant.pk),
            "slug": restaurant.slug,
            "name": {"ar": restaurant.name_ar, "en": restaurant.name_en},
        },
        "name": {"ar": item.name_ar, "en": item.name_en},
        "description": {
            "ar": item.description_ar,
            "en": item.description_en,
        },
        "price": {
            "amount": format(item.price_amount, ".2f"),
            "currency": item.currency,
        },
        "image_url": item.image_url,
        "availability": {
            "open": opened,
            "paused": paused,
            "in_stock": in_stock,
        },
        "requires_choices": any(group["min"] > 0 for group in item.groups),
    }


def resolve_targets(keys, *, latitude=None, longitude=None, customer=None):
    restaurant_ids = set()
    product_ids = set()
    for entry in keys:
        if not isinstance(entry, tuple) or len(entry) != 2:
            continue
        kind, pk = entry
        if kind == "restaurant":
            restaurant_ids.add(pk)
        elif kind == "product":
            product_ids.add(pk)

    if not restaurant_ids and not product_ids:
        return {}

    restaurants = (
        list(
            visible_restaurants()
            .filter(pk__in=restaurant_ids)
            .select_related("servicehours", "orderingpause")
        )
        if restaurant_ids
        else []
    )
    items = (
        list(
            MenuItem.objects.filter(
                pk__in=product_ids,
                is_visible=True,
                section__is_visible=True,
                section__restaurant__is_visible=True,
                section__restaurant__suspended=False,
            ).select_related(
                "section",
                "section__restaurant",
                "section__restaurant__servicehours",
                "section__restaurant__orderingpause",
            )
        )
        if product_ids
        else []
    )

    all_restaurant_ids = {r.pk for r in restaurants} | {
        item.section.restaurant_id for item in items
    }
    if not all_restaurant_ids:
        return {}

    if latitude is not None:
        eligible = serviceable_restaurant_ids(
            latitude, longitude, all_restaurant_ids, customer=customer
        )
        restaurants = [r for r in restaurants if r.pk in eligible]
        items = [item for item in items if item.section.restaurant_id in eligible]

    sold_out = (
        set(
            SoldOut.objects.filter(item_id__in=[item.pk for item in items]).values_list(
                "item_id", flat=True
            )
        )
        if items
        else set()
    )

    resolved = {}
    availability_cache = {}

    def _availability(restaurant):
        cached = availability_cache.get(restaurant.pk)
        if cached is None:
            cached = (is_open(restaurant), hasattr(restaurant, "orderingpause"))
            availability_cache[restaurant.pk] = cached
        return cached

    for restaurant in restaurants:
        opened, paused = _availability(restaurant)
        resolved[("restaurant", restaurant.pk)] = serialize_restaurant_target(
            restaurant, opened=opened, paused=paused
        )

    for item in items:
        restaurant = item.section.restaurant
        opened, paused = _availability(restaurant)
        resolved[("product", item.pk)] = serialize_product_target(
            restaurant,
            item,
            opened=opened,
            paused=paused,
            in_stock=item.pk not in sold_out,
        )

    return resolved
