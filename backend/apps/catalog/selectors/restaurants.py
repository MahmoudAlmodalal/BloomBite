from django.db import transaction
from django.db.models import Prefetch

from ..models import MenuItem, MenuSection, Restaurant


def visible_restaurants():
    return Restaurant.objects.filter(is_visible=True, suspended=False)


def published_items():
    return MenuItem.objects.filter(
        is_visible=True,
        section__is_visible=True,
        section__restaurant__in=visible_restaurants(),
    )


@transaction.atomic
def restaurant_menu(slug):
    # All three reads finish inside the same repeatable-read transaction.
    items = MenuItem.objects.filter(is_visible=True)
    sections = MenuSection.objects.filter(is_visible=True).prefetch_related(
        Prefetch("items", queryset=items)
    )
    return (
        visible_restaurants()
        .prefetch_related(Prefetch("sections", queryset=sections))
        .get(slug=slug)
    )
