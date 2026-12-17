import pytest
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models import RestrictedError

from ...models import MenuItem, MenuSection, Restaurant


@pytest.mark.parametrize(
    "value", ["-0.01", "10000000000", "1.234", "NaN", "Infinity", "-Infinity", 1.23]
)
def test_reject_invalid_prices_before_database_rounding(seeded, value):
    with pytest.raises(ValidationError):
        MenuItem.objects.update(price_amount=value)


@pytest.mark.parametrize(
    "field, value",
    [
        ("name_ar", " "),
        ("name_en", ""),
        ("description_en", "\t"),
        ("description_ar", ""),
        ("sort_order", -1),
        ("slug", "Invalid--slug"),
    ],
)
def test_postgres_constraints(seeded, field, value):
    with pytest.raises(IntegrityError), transaction.atomic():
        Restaurant.objects.update(**{field: value})


@pytest.mark.parametrize("value", ["http://example.com/map", "https://login@example.com", "bad"])
def test_reject_invalid_media(seeded, value):
    seeded.cover_url = value
    with pytest.raises(ValidationError):
        seeded.full_clean()


def test_allow_https_media_and_reject_unknown_currency(seeded):
    dish = MenuItem.objects.first()
    dish.image_url = "https://example.com/dish.jpg"
    dish.full_clean()
    dish.currency = "XYZ"
    with pytest.raises(ValidationError):
        dish.full_clean()


def test_restrict_parent_deletion(seeded):
    with pytest.raises(RestrictedError):
        seeded.delete()
    with pytest.raises(RestrictedError):
        MenuSection.objects.first().delete()


def test_private_application_protects_its_restaurant(db):
    from ...services.onboarding import create_restaurant

    draft = create_restaurant("new-cafe")
    with pytest.raises(RestrictedError):
        draft.delete()


def test_unique_slug_even_if_hidden(seeded):
    seeded.is_visible = False
    seeded.save()
    with pytest.raises(IntegrityError), transaction.atomic():
        Restaurant.objects.create(
            slug=seeded.slug,
            name_ar="آخر",
            name_en="Another",
            description_ar="اختبار",
            description_en="Test",
        )
