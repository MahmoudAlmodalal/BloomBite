import pytest
from django.core.management import call_command
from django.core.management.base import CommandError

from ...models import MenuItem, MenuSection, Restaurant


def test_seed_preserves_edits_and_restores_only_missing_records(seeded):
    original_ids = set(MenuItem.objects.values_list("pk", flat=True))
    edited = MenuItem.objects.filter(name_en="Chicken Ramen")
    edited.update(price_amount="51.25", is_visible=False)
    MenuSection.objects.update(is_visible=False)
    Restaurant.objects.update(name_en="Edited")
    MenuItem.objects.filter(name_en="Chicken Gyoza").delete()
    call_command("seed_catalog")
    call_command("seed_catalog")
    assert Restaurant.objects.get().name_en == "Edited"
    assert MenuSection.objects.filter(is_visible=False).count() == 2
    assert set(MenuItem.objects.values_list("pk", flat=True)) == original_ids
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
