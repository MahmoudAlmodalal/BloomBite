from decimal import Decimal
from uuid import UUID, uuid5

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import transaction

from ..models import MenuItem, MenuSection, Restaurant
from ..selectors.seed import existing_entry, restaurant_for_slug
from .onboarding import _application

SAMBORO_ID = UUID("a8265288-42e9-4c3d-8dd2-0512ba50c4bd")


def sample_menu():
    restaurant = Restaurant(
        id=SAMBORO_ID,
        slug="samboro-ramen",
        name_ar="سامبورو رامن",
        name_en="Samboro Ramen",
        description_ar="رامن وأطباق يابانية",
        description_en="Ramen and Japanese dishes",
    )
    ramen = MenuSection(
        id=UUID("39223f68-89d8-43a3-b1c8-133e2f800785"),
        restaurant=restaurant,
        name_ar="رامن",
        name_en="Ramen",
        sort_order=10,
    )
    sides = MenuSection(
        id=uuid5(SAMBORO_ID, "sides"),
        restaurant=restaurant,
        name_ar="أطباق جانبية",
        name_en="Sides",
        sort_order=20,
    )
    yield restaurant
    yield ramen
    yield sides
    yield MenuItem(
        id=UUID("c6ca95d5-0332-4da3-9a9b-5347c602bff8"),
        section=ramen,
        sort_order=10,
        name_ar="رامن الدجاج",
        name_en="Chicken Ramen",
        description_ar="مرق غني، دجاج طري، بيض وبصل أخضر",
        description_en="Rich broth, tender chicken, egg and green onion",
        price_amount=Decimal("49.00"),
        currency="ILS",
    )
    yield MenuItem(
        id=uuid5(SAMBORO_ID, "spicy-miso-ramen"),
        section=ramen,
        sort_order=20,
        name_ar="رامن ميسو الحار",
        name_en="Spicy Miso Ramen",
        description_ar="نودلز بمرق الميسو الحار مع الذرة والخضار",
        description_en="Noodles in spicy miso broth with corn and veggies",
        price_amount=Decimal("35.00"),
        currency="ILS",
    )
    yield MenuItem(
        id=uuid5(SAMBORO_ID, "chicken-gyoza"),
        section=sides,
        sort_order=10,
        name_ar="جيوزا الدجاج",
        name_en="Chicken Gyoza",
        description_ar="٦ قطع محمّرة تُقدّم مع صوص الصويا",
        description_en="6 pan-fried pieces served with soy sauce",
        price_amount=Decimal("40.00"),
        currency="ILS",
    )
    yield MenuItem(
        id=uuid5(SAMBORO_ID, "crispy-chicken-wings"),
        section=sides,
        sort_order=20,
        name_ar="أجنحة دجاج مقرمشة",
        name_en="Crispy Chicken Wings",
        description_ar="٦ قطع مقرمشة مع صوص حار خاص",
        description_en="6 crispy pieces with a special hot sauce",
        price_amount=Decimal("18.00"),
        currency="ILS",
    )


@transaction.atomic
def seed_catalog():
    if settings.DJANGO_ENV not in {"development", "test"}:
        raise ValidationError("Catalog seeding is restricted to development and test.")
    owner = restaurant_for_slug("samboro-ramen")
    if owner and owner.pk != SAMBORO_ID:
        raise ValidationError("Another restaurant already owns samboro-ramen.")
    created = 0
    for entry in sample_menu():
        existing = existing_entry(entry)
        if existing:
            if isinstance(entry, Restaurant) and existing.slug != entry.slug:
                raise ValidationError("The sample restaurant ID has a different slug.")
            if isinstance(entry, MenuSection) and existing.restaurant_id != entry.restaurant_id:
                raise ValidationError("The sample section ID belongs to a different restaurant.")
            if isinstance(entry, MenuItem) and existing.section_id != entry.section_id:
                raise ValidationError("The sample dish ID belongs to a different section.")
            continue
        entry.is_visible = True
        entry.full_clean()
        entry.save(force_insert=True)
        if isinstance(entry, Restaurant):
            _application(entry).save()
        created += 1
    return created
