from uuid import UUID

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from ...models import Restaurant
from ...selectors.restaurants import restaurant_menu, visible_restaurants
from ...serializers.catalog import MenuSerializer


def create_restaurant(number, *, sort_order, visible=True):
    return Restaurant.objects.create(
        id=UUID(int=number),
        slug=f"restaurant-{number}",
        name_ar=f"مطعم {number}",
        name_en=f"Restaurant {number}",
        description_ar="وصف",
        description_en="Description",
        sort_order=sort_order,
        is_visible=visible,
    )


@pytest.mark.django_db
def test_hidden_restaurants_are_excluded():
    hidden = create_restaurant(1, sort_order=0, visible=False)
    visible = create_restaurant(2, sort_order=10)

    assert list(visible_restaurants()) == [visible]
    with pytest.raises(Restaurant.DoesNotExist):
        restaurant_menu(hidden.slug)


@pytest.mark.django_db
def test_display_order_takes_priority_over_uuid_and_uuid_breaks_ties():
    last = create_restaurant(1, sort_order=20)
    second = create_restaurant(3, sort_order=10)
    first = create_restaurant(2, sort_order=10)

    assert list(visible_restaurants()) == [first, second, last]


def test_menu_scopes_visible_sections_and_items_to_the_requested_restaurant(seeded, cafe):
    drinks = cafe.sections.get(name_en="Drinks")
    drinks.items.filter(name_en="Coffee").update(is_visible=False)
    cafe.sections.filter(name_en="Desserts").update(is_visible=False)

    menu = restaurant_menu(cafe.slug)
    assert menu == cafe
    (section,) = menu.sections.all()
    assert section == drinks
    assert [item.name_en for item in section.items.all()] == ["Mint Tea"]

    cafe.sections.update(is_visible=False)
    assert not restaurant_menu(cafe.slug).sections.all()
    assert len(restaurant_menu(seeded.slug).sections.all()) == 2


def test_menu_orders_sections_and_items_by_display_order_then_uuid(cafe):
    drinks, desserts = restaurant_menu(cafe.slug).sections.all()
    assert [drinks.name_en, desserts.name_en] == ["Drinks", "Desserts"]
    assert [item.name_en for item in drinks.items.all()] == ["Mint Tea", "Coffee"]

    cafe.sections.update(sort_order=0)
    drinks.items.update(sort_order=0)
    first, second = restaurant_menu(cafe.slug).sections.all()
    assert [first, second] == [desserts, drinks]
    assert [item.name_en for item in second.items.all()] == ["Coffee", "Mint Tea"]


def test_menu_prefetches_all_data_before_serialization(seeded, django_assert_num_queries):
    with CaptureQueriesContext(connection) as queries:
        menu = restaurant_menu(seeded.slug)
    # Ignore transaction control statements, including pytest's nested savepoint.
    reads = [query["sql"] for query in queries if query["sql"].startswith("SELECT")]
    assert len(reads) == 3, reads
    with django_assert_num_queries(0):
        data = MenuSerializer(menu).data
    assert [len(section["items"]) for section in data["sections"]] == [2, 2]
