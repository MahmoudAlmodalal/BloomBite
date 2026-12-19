import uuid
from decimal import Decimal

import pytest

from apps.catalog.models import MenuItem, MenuSection, OrderingPause, Restaurant, SoldOut
from apps.catalog.selectors.listings import resolve_targets
from apps.delivery.models import DeliveryOption, DeliveryZone


def _cover(restaurant, *, south="31.400000", north="31.600000", west="34.400000", east="34.600000"):
    zone = DeliveryZone.objects.create(
        restaurant=restaurant,
        name="Gaza",
        south=Decimal(south),
        north=Decimal(north),
        west=Decimal(west),
        east=Decimal(east),
        priority=1,
        enabled=True,
        selected_mode="merchant",
    )
    DeliveryOption.objects.create(
        zone=zone,
        mode="merchant",
        enabled=True,
        fee=Decimal("5.00"),
        minimum_subtotal=Decimal("0.00"),
        currency="ILS",
    )


@pytest.mark.django_db
def test_resolve_targets_empty_and_unknown_keys():
    assert resolve_targets([]) == {}
    missing_rest = ("restaurant", uuid.uuid4())
    missing_prod = ("product", uuid.uuid4())
    assert resolve_targets([missing_rest, missing_prod]) == {}


@pytest.mark.django_db
def test_resolve_targets_returns_only_published_visible_targets():
    visible = Restaurant.objects.create(
        slug="visible-rest",
        name_ar="مطعم ظاهر",
        name_en="Visible Rest",
        description_ar="وصف",
        description_en="Desc",
        is_visible=True,
    )
    OrderingPause.objects.create(restaurant=visible)

    hidden_rest = Restaurant.objects.create(
        slug="hidden-rest",
        name_ar="مطعم مخفي",
        name_en="Hidden Rest",
        description_ar="وصف",
        description_en="Desc",
        is_visible=False,
    )
    suspended_rest = Restaurant.objects.create(
        slug="suspended-rest",
        name_ar="مطعم موقوف",
        name_en="Suspended Rest",
        description_ar="وصف",
        description_en="Desc",
        is_visible=True,
        suspended=True,
    )

    visible_section = MenuSection.objects.create(
        restaurant=visible, name_ar="قسم", name_en="Section", is_visible=True
    )
    hidden_section = MenuSection.objects.create(
        restaurant=visible, name_ar="مخفي", name_en="Hidden", is_visible=False
    )
    sold_out_item = MenuItem.objects.create(
        section=visible_section,
        name_ar="طبق منتهي",
        name_en="Sold Out Dish",
        description_ar="وصف",
        description_en="Desc",
        price_amount=Decimal("25.00"),
        currency="ILS",
        is_visible=True,
    )
    SoldOut.objects.create(item=sold_out_item)
    hidden_item = MenuItem.objects.create(
        section=visible_section,
        name_ar="طبق مخفي",
        name_en="Hidden Dish",
        description_ar="وصف",
        description_en="Desc",
        price_amount=Decimal("15.00"),
        currency="ILS",
        is_visible=False,
    )
    hidden_section_item = MenuItem.objects.create(
        section=hidden_section,
        name_ar="بقسم مخفي",
        name_en="In Hidden Section",
        description_ar="وصف",
        description_en="Desc",
        price_amount=Decimal("20.00"),
        currency="ILS",
        is_visible=True,
    )

    keys = [
        ("restaurant", visible.pk),
        ("restaurant", hidden_rest.pk),
        ("restaurant", suspended_rest.pk),
        ("product", sold_out_item.pk),
        ("product", hidden_item.pk),
        ("product", hidden_section_item.pk),
        ("unknown", visible.pk),
    ]
    resolved = resolve_targets(keys)

    assert set(resolved.keys()) == {
        ("restaurant", visible.pk),
        ("product", sold_out_item.pk),
    }

    rest_target = resolved[("restaurant", visible.pk)]
    assert rest_target["type"] == "restaurant"
    assert rest_target["id"] == str(visible.pk)
    assert rest_target["slug"] == "visible-rest"
    assert rest_target["name"] == {"ar": "مطعم ظاهر", "en": "Visible Rest"}
    assert rest_target["description"] == {"ar": "وصف", "en": "Desc"}
    assert rest_target["image_url"] is None
    assert rest_target["availability"]["paused"] is True
    assert isinstance(rest_target["availability"]["open"], bool)

    prod_target = resolved[("product", sold_out_item.pk)]
    assert prod_target["type"] == "product"
    assert prod_target["id"] == str(sold_out_item.pk)
    assert prod_target["restaurant"] == {
        "id": str(visible.pk),
        "slug": "visible-rest",
        "name": {"ar": "مطعم ظاهر", "en": "Visible Rest"},
    }
    assert prod_target["price"] == {"amount": "25.00", "currency": "ILS"}
    assert prod_target["availability"]["paused"] is True
    assert prod_target["availability"]["in_stock"] is False


@pytest.mark.django_db
def test_resolve_targets_filters_unserviceable_when_location_supplied():
    covered = Restaurant.objects.create(
        slug="covered-rest",
        name_ar="مغطى",
        name_en="Covered",
        description_ar="وصف",
        description_en="Desc",
        is_visible=True,
    )
    _cover(covered, south="31.400000", north="31.600000", west="34.400000", east="34.600000")
    covered_section = MenuSection.objects.create(
        restaurant=covered, name_ar="قسم", name_en="Section", is_visible=True
    )
    covered_item = MenuItem.objects.create(
        section=covered_section,
        name_ar="طبق مغطى",
        name_en="Covered Dish",
        description_ar="وصف",
        description_en="Desc",
        price_amount=Decimal("30.00"),
        currency="ILS",
        is_visible=True,
    )

    far = Restaurant.objects.create(
        slug="far-rest",
        name_ar="بعيد",
        name_en="Far",
        description_ar="وصف",
        description_en="Desc",
        is_visible=True,
    )
    _cover(far, south="32.000000", north="32.200000", west="35.000000", east="35.200000")
    far_section = MenuSection.objects.create(
        restaurant=far, name_ar="قسم", name_en="Section", is_visible=True
    )
    far_item = MenuItem.objects.create(
        section=far_section,
        name_ar="طبق بعيد",
        name_en="Far Dish",
        description_ar="وصف",
        description_en="Desc",
        price_amount=Decimal("30.00"),
        currency="ILS",
        is_visible=True,
    )

    resolved = resolve_targets(
        [
            ("restaurant", covered.pk),
            ("restaurant", far.pk),
            ("product", covered_item.pk),
            ("product", far_item.pk),
        ],
        latitude=Decimal("31.500000"),
        longitude=Decimal("34.500000"),
    )

    assert set(resolved.keys()) == {
        ("restaurant", covered.pk),
        ("product", covered_item.pk),
    }
