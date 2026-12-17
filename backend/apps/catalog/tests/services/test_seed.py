from uuid import UUID

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError

from ...models import MenuItem, MenuSection, Restaurant


def record_ids(model):
    return set(model.objects.values_list("pk", flat=True))


def test_seed_preserves_edits_and_restores_only_missing_records(seeded):
    section_ids = record_ids(MenuSection)
    dish_ids = record_ids(MenuItem)
    assert len(section_ids) == 2
    assert len(dish_ids) == 4
    edited = MenuItem.objects.filter(name_en="Chicken Ramen")
    edited.update(price_amount="51.25", is_visible=False)
    MenuSection.objects.update(is_visible=False)
    Restaurant.objects.update(name_en="Edited")
    MenuItem.objects.filter(name_en="Chicken Gyoza").delete()
    call_command("seed_catalog")
    call_command("seed_catalog")
    restaurant = Restaurant.objects.get()
    assert restaurant.pk == seeded.pk
    assert restaurant.name_en == "Edited"
    assert record_ids(MenuSection) == section_ids
    assert MenuSection.objects.filter(is_visible=False).count() == 2
    assert record_ids(MenuItem) == dish_ids
    assert edited.filter(price_amount="51.25", is_visible=False).exists()


@pytest.mark.django_db
def test_slug_conflict(settings):
    settings.DJANGO_ENV = "test"
    owner = Restaurant.objects.create(
        slug="samboro-ramen",
        name_ar="آخر",
        name_en="Other",
        description_ar="اختبار",
        description_en="Test",
    )
    with pytest.raises(CommandError, match="already owns"):
        call_command("seed_catalog")
    assert Restaurant.objects.get() == owner
    assert not MenuSection.objects.exists()


def test_restaurant_id_with_different_slug_is_preserved(seeded):
    Restaurant.objects.filter(pk=seeded.pk).update(slug="renamed-ramen")

    with pytest.raises(CommandError, match="different slug"):
        call_command("seed_catalog")

    assert Restaurant.objects.get().slug == "renamed-ramen"


def test_section_conflict_rolls_back_new_restaurant(cafe, settings):
    settings.DJANGO_ENV = "test"
    section = cafe.sections.create(
        id=UUID("39223f68-89d8-43a3-b1c8-133e2f800785"), name_ar="حساء", name_en="Soup"
    )

    with pytest.raises(CommandError, match="different restaurant"):
        call_command("seed_catalog")

    assert Restaurant.objects.get() == cafe
    assert cafe.sections.get(pk=section.pk).name_en == "Soup"


def test_dish_moved_within_samboro_rolls_back_earlier_insert(seeded):
    ramen = seeded.sections.get(name_en="Ramen")
    ramen.items.filter(name_en="Chicken Ramen").delete()
    wings = MenuItem.objects.filter(name_en="Crispy Chicken Wings")
    wings.update(section=ramen)

    with pytest.raises(CommandError, match="different section"):
        call_command("seed_catalog")

    assert not MenuItem.objects.filter(name_en="Chicken Ramen").exists()
    assert wings.get().section_id == ramen.pk


@pytest.mark.django_db
def test_seed_rolls_back_on_invalid_item(settings):
    settings.DJANGO_ENV = "test"
    settings.CATALOG_CURRENCIES = ["USD"]
    with pytest.raises(CommandError, match="currency"):
        call_command("seed_catalog")
    assert not Restaurant.objects.exists()
    assert not MenuSection.objects.exists()


@pytest.mark.django_db
def test_production_seed_refused(settings):
    settings.DJANGO_ENV = "production"
    with pytest.raises(CommandError, match="restricted"):
        call_command("seed_catalog")
    assert not Restaurant.objects.exists()
