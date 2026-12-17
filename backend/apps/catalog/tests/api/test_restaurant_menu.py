from concurrent.futures import ThreadPoolExecutor

import pytest
from django.db import connection, transaction

from ...models import MenuItem, MenuSection, Restaurant
from .helpers import LIST, read


def test_each_slug_returns_its_complete_bilingual_menu(client, seeded, cafe):
    for restaurant in (seeded, cafe):
        menu = read(client, f"{LIST}/{restaurant.slug}")
        assert menu["id"] == str(restaurant.id)
        assert menu["slug"] == restaurant.slug
        assert menu["name"] == {"ar": restaurant.name_ar, "en": restaurant.name_en}
        for section, group in zip(restaurant.sections.all(), menu["sections"], strict=True):
            assert group["id"] == str(section.id)
            assert group["name"] == {"ar": section.name_ar, "en": section.name_en}
            for dish, item in zip(section.items.all(), group["items"], strict=True):
                assert item["id"] == str(dish.id)
                assert item["name"] == {"ar": dish.name_ar, "en": dish.name_en}
                assert item["description"] == {
                    "ar": dish.description_ar,
                    "en": dish.description_en,
                }
                assert item["price"] == {
                    "amount": f"{dish.price_amount:.2f}",
                    "currency": dish.currency,
                }


def test_hidden_section_and_dish_leave_visible_siblings_and_empty_section(client, cafe):
    cafe.sections.filter(name_en="Desserts").update(is_visible=False)
    drinks = cafe.sections.get(name_en="Drinks")
    drinks.items.filter(name_en="Coffee").update(is_visible=False)
    empty = cafe.sections.create(name_ar="وجبات", name_en="Meals", sort_order=30, is_visible=True)

    visible, empty_section = read(client, f"{LIST}/{cafe.slug}")["sections"]
    assert visible["id"] == str(drinks.id)
    assert [item["name"]["en"] for item in visible["items"]] == ["Mint Tea"]
    assert empty_section["id"] == str(empty.id)
    assert empty_section["items"] == []


@pytest.mark.parametrize("amount", ["0.00", "9999999999.99"])
def test_price_boundaries(client, seeded, amount):
    MenuItem.objects.update(price_amount=amount)
    assert read(client)["sections"][0]["items"][0]["price"]["amount"] == amount


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("publish_after", [Restaurant, MenuSection])
def test_concurrent_change_never_mixes_menu_versions(seeded, client, publish_after):
    def publish():
        try:
            with transaction.atomic():
                Restaurant.objects.filter(pk=seeded.pk).update(name_en="Updated")
                MenuSection.objects.filter(restaurant=seeded, name_en="Ramen").update(
                    name_en="Noodles"
                )
                MenuItem.objects.filter(section__restaurant=seeded).update(price_amount="60.00")
        finally:
            connection.close()

    published = False
    target = f'FROM "{publish_after._meta.db_table}"'

    def publish_between_reads(execute, sql, params, many, context):
        nonlocal published
        result = execute(sql, params, many, context)
        if not published and sql.startswith("SELECT") and target in sql:
            published = True
            with ThreadPoolExecutor(max_workers=1) as pool:
                pool.submit(publish).result(timeout=10)
        return result

    with connection.execute_wrapper(publish_between_reads):
        old = read(client)
    assert published
    assert old["name"]["en"] == "Samboro Ramen"
    assert old["sections"][0]["name"]["en"] == "Ramen"
    assert old["sections"][0]["items"][0]["price"]["amount"] == "49.00"
    new = read(client)
    assert new["name"]["en"] == "Updated"
    assert new["sections"][0]["name"]["en"] == "Noodles"
    assert new["sections"][0]["items"][0]["price"]["amount"] == "60.00"
