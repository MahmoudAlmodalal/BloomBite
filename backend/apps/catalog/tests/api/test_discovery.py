from decimal import Decimal

import pytest
from django.utils import timezone

from apps.delivery.models import DeliveryZone

from ...models import MenuSection, OrderingPause, Restaurant, ServiceHours
from .helpers import DISCOVERY, read

pytestmark = pytest.mark.django_db
EMPTY_PAGE = {"items": [], "total": 0, "offset": 0, "limit": 20, "has_more": False}


def place(slug, name_ar, name_en, *, sort_order=10, visible=True, suspended=False):
    return Restaurant.objects.create(
        slug=slug,
        sort_order=sort_order,
        name_ar=name_ar,
        name_en=name_en,
        description_ar="وصف المطعم",
        description_en="Restaurant description",
        is_visible=visible,
        suspended=suspended,
    )


def section(restaurant, *, visible=True, sort_order=10):
    return MenuSection.objects.create(
        restaurant=restaurant,
        sort_order=sort_order,
        name_ar="القسم",
        name_en="Section",
        is_visible=visible,
    )


def dish(group, name_ar, name_en, *, sort_order=10, visible=True, amount="12.50"):
    return group.items.create(
        sort_order=sort_order,
        name_ar=name_ar,
        name_en=name_en,
        description_ar="طبق تجريبي",
        description_en="Test dish",
        price_amount=Decimal(amount),
        currency="ILS",
        is_visible=visible,
    )


def zone(restaurant, *, south="31.0", north="32.0", west="34.0", east="35.0", selected="merchant"):
    area = DeliveryZone.objects.create(
        restaurant=restaurant,
        name="Centre",
        south=south,
        north=north,
        west=west,
        east=east,
        priority=1,
        enabled=True,
        selected_mode=selected,
    )
    area.options.create(
        mode="merchant", enabled=True, fee="4.50", minimum_subtotal="20.00", currency="ILS"
    )
    return area


def test_bilingual_partial_queries_and_common_arabic_spelling_variants(client):
    restaurant = place("olive-cafe", "مقهى الزيتون", "Olive Cafe")
    group = section(restaurant)
    shawarma = dish(group, "شاورمة الدجاج", "Chicken Shawarma")
    pizza = dish(group, "ايطالي بيتزا", "Italian Pizza")

    # English partials match regardless of case and interface language.
    read_headers = ({}, {"HTTP_ACCEPT_LANGUAGE": "ar"}, {"HTTP_ACCEPT_LANGUAGE": "en"})
    for headers in read_headers:
        payload = read(client, DISCOVERY, params={"q": "CHICK shaw"}, **headers)
        assert [(item["type"], item["id"]) for item in payload["items"]] == [
            ("product", str(shawarma.pk))
        ]

    # Alef hamza, ta marbuta and alef maqsura variants match the same records.
    for query, expected in [
        ("إيطالي", [("product", str(pizza.pk))]),
        ("ايطالي", [("product", str(pizza.pk))]),
        ("شاورمه", [("product", str(shawarma.pk))]),
        ("شاورمة", [("product", str(shawarma.pk))]),
        ("مقهي", [("restaurant", str(restaurant.pk))]),
        ("مِقْهَى", [("restaurant", str(restaurant.pk))]),
        ("زيتون", [("restaurant", str(restaurant.pk))]),
        ("دجاج", [("product", str(shawarma.pk))]),
        ("izza", [("product", str(pizza.pk))]),
    ]:
        payload = read(client, DISCOVERY, params={"q": query})
        assert [(item["type"], item["id"]) for item in payload["items"]] == expected, query


def test_distinct_targets_rank_deterministically_and_bound_results(client):
    later = place("pizza-palace", "قصر البيتزا", "Pizza Palace", sort_order=20)
    earlier = place(
        "pizza-palace-express", "قصر البيتزا السريع", "Pizza Palace Express", sort_order=10
    )
    hidden = place(
        "pizza-palace-secret", "قصر البيتزا المخفي", "Pizza Palace Secret", visible=False
    )
    suspended = place(
        "pizza-palace-paused", "قصر البيتزا المعلق", "Pizza Palace Paused", suspended=True
    )
    palace_menu = section(later)
    express_menu = section(earlier)
    palace_dish = dish(palace_menu, "بيتزا مارغريتا", "Margherita Pizza")
    express_dish = dish(express_menu, "بيتزا الدجاج", "Chicken Pizza")
    section(hidden).items.create(
        name_ar="بيتزا مخفية",
        name_en="Hidden Pizza",
        description_ar="مخفي",
        description_en="Hidden",
        price_amount="10.00",
        currency="ILS",
        is_visible=True,
    )
    section(suspended)

    payload = read(client, DISCOVERY, params={"q": "pizza"})
    identifiers = [(item["type"], item.get("slug"), item["id"]) for item in payload["items"]]
    assert ("restaurant", "pizza-palace-express", str(earlier.pk)) in identifiers
    assert ("restaurant", "pizza-palace", str(later.pk)) in identifiers
    assert ("product", None, str(palace_dish.pk)) in identifiers
    assert ("product", None, str(express_dish.pk)) in identifiers
    assert all(item["id"] not in {str(hidden.pk), str(suspended.pk)} for item in payload["items"])
    assert not any(item.get("slug", "").endswith(("secret", "paused")) for item in payload["items"])

    # Exact names outrank word-prefix matches and equal scores follow sort order.
    exact = read(client, DISCOVERY, params={"q": "Pizza Palace Express"})
    assert exact["items"][0]["slug"] == "pizza-palace-express"
    ranked = read(client, DISCOVERY, params={"q": "pizza"})
    restaurants = [item["slug"] for item in ranked["items"] if item["type"] == "restaurant"]
    assert restaurants == ["pizza-palace-express", "pizza-palace"]
    assert ranked == read(client, DISCOVERY, params={"q": "pizza"})

    # Products carry the stable restaurant slug and their own ID and price.
    product = next(item for item in ranked["items"] if item["id"] == str(palace_dish.pk))
    assert product == {
        "type": "product",
        "id": str(palace_dish.pk),
        "restaurant": {
            "id": str(later.pk),
            "slug": "pizza-palace",
            "name": {"ar": "قصر البيتزا", "en": "Pizza Palace"},
        },
        "name": {"ar": "بيتزا مارغريتا", "en": "Margherita Pizza"},
        "description": {"ar": "طبق تجريبي", "en": "Test dish"},
        "price": {"amount": "12.50", "currency": "ILS"},
        "image_url": None,
        "availability": {"open": True, "paused": False, "in_stock": True},
        "requires_choices": False,
    }

    bounded = read(client, DISCOVERY, params={"q": "pizza", "limit": 2})
    assert len(bounded["items"]) == 2
    assert bounded["items"] == ranked["items"][:2]


def test_hidden_restaurants_sections_and_dishes_never_appear(client, seeded):
    hidden_dish = seeded.sections.first().items.first()
    hidden_dish.is_visible = False
    hidden_dish.save()
    other_section = seeded.sections.last()
    hidden_section_item = other_section.items.first()
    other_section.is_visible = False
    other_section.save()
    hidden_restaurant = place("hidden-kitchen", "مطبخ مخفي", "Hidden Kitchen", visible=False)
    group = section(hidden_restaurant)
    hidden_dish_item = dish(group, "رامن مخفي", "Hidden Ramen")

    payload = read(client, DISCOVERY, params={"q": "ramen"})
    returned = {item["id"] for item in payload["items"]}
    assert str(hidden_dish.pk) not in returned
    assert str(hidden_section_item.pk) not in returned
    assert str(hidden_restaurant.pk) not in returned
    assert str(hidden_dish_item.pk) not in returned
    assert ("restaurant", str(seeded.pk)) in {
        (item["type"], item["id"]) for item in payload["items"]
    }

    seeded.is_visible = False
    seeded.save()
    assert read(client, DISCOVERY, params={"q": "ramen"}) == EMPTY_PAGE
    assert read(client, DISCOVERY, params={"q": "hidden"}) == EMPTY_PAGE
    hidden_restaurant.is_visible = True
    hidden_restaurant.save()
    hidden_restaurant.suspended = True
    hidden_restaurant.save()
    assert read(client, DISCOVERY, params={"q": "hidden"}) == EMPTY_PAGE


def test_no_matches_returns_empty_items(client, seeded):
    assert read(client, DISCOVERY, params={"q": "zzzz"}) == EMPTY_PAGE
    assert read(client, DISCOVERY, params={"q": "وجبة غير موجودة"}) == EMPTY_PAGE
    assert read(client, DISCOVERY, params={"q": "!!!"}) == EMPTY_PAGE
    assert read(client, DISCOVERY, params={"q": "ــــ"}) == EMPTY_PAGE


def test_closed_paused_and_sold_out_are_labeled(client, seeded, monkeypatch):
    from datetime import datetime

    from ...models import SoldOut

    monkeypatch.setattr(
        timezone, "now", lambda: datetime.fromisoformat("2026-12-14T12:00:00+00:00")
    )
    dish_item = seeded.sections.first().items.first()
    ServiceHours.objects.create(
        restaurant=seeded,
        timezone="Asia/Tokyo",
        weekly=[None] * 7,
        exceptions={},
    )
    OrderingPause.objects.create(restaurant=seeded)

    payload = read(client, DISCOVERY, params={"q": "ramen"})
    restaurant = next(item for item in payload["items"] if item["type"] == "restaurant")
    product = next(item for item in payload["items"] if item["id"] == str(dish_item.pk))
    assert restaurant["availability"] == {"open": False, "paused": True}
    assert product["availability"] == {"open": False, "paused": True, "in_stock": True}

    SoldOut.objects.create(item=dish_item)
    payload = read(client, DISCOVERY, params={"q": "ramen"})
    product = next(item for item in payload["items"] if item["id"] == str(dish_item.pk))
    assert product["availability"]["in_stock"] is False


def test_requires_choices_reflects_required_groups(client):
    restaurant = place("choice-kitchen", "مطبخ الخيارات", "Choice Kitchen")
    group = section(restaurant)
    simple = dish(group, "طبق بسيط", "Simple Bowl")
    optional_only = dish(group, "طبق اختياري", "Optional Bowl")
    optional_only.groups = [
        {
            "id": "g-opt",
            "name": {"ar": "إضافات", "en": "Extras"},
            "min": 0,
            "max": 2,
            "choices": [],
        }
    ]
    optional_only.save(update_fields=["groups"])
    required = dish(group, "طبق بخيارات", "Required Bowl")
    required.groups = [
        {
            "id": "g-req",
            "name": {"ar": "الحجم", "en": "Size"},
            "min": 1,
            "max": 1,
            "choices": [],
        }
    ]
    required.save(update_fields=["groups"])

    payload = read(client, DISCOVERY, params={"q": "bowl"})
    by_id = {item["id"]: item for item in payload["items"] if item["type"] == "product"}
    assert by_id[str(simple.pk)]["requires_choices"] is False
    assert by_id[str(optional_only.pk)]["requires_choices"] is False
    assert by_id[str(required.pk)]["requires_choices"] is True
    # Restaurant targets must not include requires_choices.
    rest_payload = read(client, DISCOVERY, params={"q": "choice kitchen"})
    rest = next(item for item in rest_payload["items"] if item["type"] == "restaurant")
    assert "requires_choices" not in rest


def test_location_limits_results_to_deliverable_restaurants(client):
    near = place("near-kitchen", "مطبخ قريب", "Near Kitchen", sort_order=10)
    far = place("far-kitchen", "مطبخ بعيد", "Far Kitchen", sort_order=20)
    dish(section(near), "برجر قريب", "Near Burger")
    dish(section(far), "برجر بعيد", "Far Burger")
    zone(near, south="31.4", north="31.6", west="34.4", east="34.6")

    payload = read(
        client, DISCOVERY, params={"q": "kitchen", "latitude": "31.5", "longitude": "34.5"}
    )
    assert [item["slug"] for item in payload["items"]] == ["near-kitchen"]
    assert [item["type"] for item in payload["items"]] == ["restaurant"]

    dishes = read(
        client, DISCOVERY, params={"q": "burger", "latitude": "31.5", "longitude": "34.5"}
    )
    assert [item["id"] for item in dishes["items"]] == [str(near.sections.first().items.first().pk)]
    empty = read(client, DISCOVERY, params={"q": "burger", "latitude": "33", "longitude": "33"})
    assert empty == EMPTY_PAGE
    # Without a selected location both published restaurants remain searchable.
    assert len(read(client, DISCOVERY, params={"q": "kitchen"})["items"]) == 2
    # Disabled zones or an unselected mode no longer make a restaurant serviceable.
    near.deliveryzone_set.update(selected_mode="")
    unselected = read(
        client, DISCOVERY, params={"q": "kitchen", "latitude": "31.5", "longitude": "34.5"}
    )
    assert unselected == EMPTY_PAGE


@pytest.mark.parametrize(
    ("params", "code"),
    [
        ({}, "invalid_query"),
        ({"q": "   "}, "invalid_query"),
        ({"q": "x" * 81}, "invalid_query"),
        ({"q": "ramen", "latitude": "31.5"}, "invalid_location"),
        ({"q": "ramen", "longitude": "34.5"}, "invalid_location"),
        ({"q": "ramen", "latitude": "91", "longitude": "34.5"}, "invalid_location"),
        ({"q": "ramen", "latitude": "31.5", "longitude": "181"}, "invalid_location"),
        ({"q": "ramen", "latitude": "31.1234567", "longitude": "34.5"}, "invalid_location"),
        ({"q": "ramen", "latitude": "abc", "longitude": "34.5"}, "invalid_location"),
        ({"q": "ramen", "limit": "0"}, "invalid_limit"),
        ({"q": "ramen", "limit": "51"}, "invalid_limit"),
        ({"q": "ramen", "limit": "1.5"}, "invalid_limit"),
    ],
)
def test_invalid_parameters_use_documented_errors(client, params, code):
    body = read(client, DISCOVERY, 400, params=params)
    assert body["error"]["code"] == code
