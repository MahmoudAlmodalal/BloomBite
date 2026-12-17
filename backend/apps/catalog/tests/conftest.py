from decimal import Decimal
from uuid import UUID

import pytest
from django.core.management import call_command

from ..models import Restaurant


@pytest.fixture
def seeded(db, settings):
    settings.DJANGO_ENV = "test"
    call_command("seed_catalog")
    return Restaurant.objects.get(slug="samboro-ramen")


@pytest.fixture
def cafe(db, settings):
    settings.CATALOG_CURRENCIES = ["ILS", "USD"]
    restaurant = Restaurant.objects.create(
        slug="olive-cafe",
        name_ar="مقهى الزيتون",
        name_en="Olive Cafe",
        description_ar="مشروبات وحلويات",
        description_en="Drinks and desserts",
        is_visible=True,
    )
    # UUID order deliberately opposes display order for both sections and drinks.
    drinks = restaurant.sections.create(
        id=UUID(int=2), name_ar="مشروبات", name_en="Drinks", sort_order=10, is_visible=True
    )
    desserts = restaurant.sections.create(
        id=UUID(int=1), name_ar="حلويات", name_en="Desserts", sort_order=20, is_visible=True
    )
    drinks.items.create(
        id=UUID(int=2),
        name_ar="شاي بالنعناع",
        name_en="Mint Tea",
        description_ar="شاي أسود بالنعناع الطازج",
        description_en="Black tea with fresh mint",
        price_amount=Decimal("2.50"),
        currency="USD",
        sort_order=10,
        is_visible=True,
    )
    drinks.items.create(
        id=UUID(int=1),
        name_ar="قهوة",
        name_en="Coffee",
        description_ar="قهوة بالهيل",
        description_en="Coffee with cardamom",
        price_amount=Decimal("3.25"),
        currency="USD",
        sort_order=20,
        is_visible=True,
    )
    desserts.items.create(
        id=UUID(int=3),
        name_ar="كنافة",
        name_en="Knafeh",
        description_ar="كنافة بالجبن والفستق",
        description_en="Knafeh with cheese and pistachios",
        price_amount=Decimal("5.05"),
        currency="USD",
        is_visible=True,
    )
    return restaurant
