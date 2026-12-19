"""Account cart snapshots and shared checkout pricing."""

from uuid import UUID

from django.conf import settings

from apps.catalog.selectors.restaurants import published_items
from apps.catalog.services.availability import availability
from apps.catalog.services.choices import calculate

from .models import Cart


def lock_cart(request):
    """Read in the caller's atomic transaction. Empty accounts need no writes."""
    return Cart.objects.select_for_update().filter(owner=request.identity).first() or Cart(
        owner=request.identity
    )


def _id(value):
    if not isinstance(value, str) or str(UUID(value)) != value:
        raise ValueError
    return value


def reprice(lines):
    """Price published dishes in the current snapshot, preserving first-add order."""
    if not lines:
        return []
    restaurant_id = _id(lines[0].get("restaurant_id"))
    item_ids = {_id(line.get("item_id")) for line in lines}
    items = {
        str(item.id): item
        for item in published_items()
        .select_related("section__restaurant")
        .filter(section__restaurant_id=restaurant_id, pk__in=item_ids)
    }
    if items.keys() != item_ids:
        raise ValueError
    first = items[lines[0]["item_id"]]
    status = availability(first.section.restaurant)
    if not status["open"] or status["paused"] or item_ids.intersection(status["sold_out"]):
        raise ValueError
    if first.currency not in settings.CATALOG_CURRENCIES:
        raise ValueError

    result = {}
    for line in lines:
        item = items[line["item_id"]]
        if line.get("restaurant_id") != restaurant_id or item.currency != first.currency:
            raise ValueError
        config = {"quantity": line.get("quantity"), "selections": line.get("selections")}
        amount = calculate(item, config)
        picks = sorted((pick["group_id"], pick["choice_id"]) for pick in config["selections"])
        key = (line["item_id"], tuple(picks))
        if key in result:
            config["quantity"] += result[key]["quantity"]
            amount = calculate(item, config)
        names = {(g["id"], c["id"]): c["name"] for g in item.groups for c in g["choices"]}
        result[key] = {
            "restaurant_id": restaurant_id,
            "restaurant_slug": item.section.restaurant.slug,
            "item_id": line["item_id"],
            "quantity": config["quantity"],
            "selections": [{"group_id": g, "choice_id": c} for g, c in picks],
            "name": {"en": item.name_en, "ar": item.name_ar},
            "choice_names": [names[pick] for pick in picks],
            "currency": item.currency,
            "amount": format(amount, ".2f"),
        }
    return list(result.values())
