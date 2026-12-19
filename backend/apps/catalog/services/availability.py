from ..models import MenuItem


def visible_items(restaurant):
    return MenuItem.objects.filter(
        section__restaurant=restaurant, section__is_visible=True, is_visible=True
    ).order_by("section__sort_order", "section_id", "sort_order", "id")


def availability(restaurant):
    held = visible_items(restaurant).filter(soldout__isnull=False)
    return {
        "open": True,
        "paused": False,
        "sold_out": [str(pk) for pk in held.values_list("pk", flat=True)],
    }
