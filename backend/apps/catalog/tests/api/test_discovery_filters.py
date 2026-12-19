from decimal import Decimal

import pytest

from apps.catalog.models import MenuItem, MenuSection, Restaurant
from apps.delivery.models import DeliveryOption, DeliveryZone

from .helpers import DISCOVERY, read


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


def _seed_catalog():
    r1 = Restaurant.objects.create(
        slug="alpha-pizza",
        name_ar="ألفا بيتزا",
        name_en="Alpha Pizza",
        description_ar="وصف",
        description_en="Desc",
        sort_order=1,
        is_visible=True,
    )
    _cover(r1, south="31.400000", north="31.600000", west="34.400000", east="34.600000")
    s1 = MenuSection.objects.create(
        restaurant=r1, name_ar="بيتزا", name_en="Pizza", sort_order=1, is_visible=True
    )
    p1 = MenuItem.objects.create(
        section=s1,
        name_ar="بيتزا رخيصة",
        name_en="Pizza Budget",
        description_ar="وصف",
        description_en="Desc",
        price_amount=Decimal("20.00"),
        currency="ILS",
        sort_order=1,
        is_visible=True,
    )
    p2 = MenuItem.objects.create(
        section=s1,
        name_ar="بيتزا متساوية ١",
        name_en="Pizza Equal 1",
        description_ar="وصف",
        description_en="Desc",
        price_amount=Decimal("30.00"),
        currency="ILS",
        sort_order=2,
        is_visible=True,
    )
    p3 = MenuItem.objects.create(
        section=s1,
        name_ar="بيتزا متساوية ٢",
        name_en="Pizza Equal 2",
        description_ar="وصف",
        description_en="Desc",
        price_amount=Decimal("30.00"),
        currency="ILS",
        sort_order=3,
        is_visible=True,
    )

    r2 = Restaurant.objects.create(
        slug="beta-pizza",
        name_ar="بيتا بيتزا",
        name_en="Beta Pizza",
        description_ar="وصف",
        description_en="Desc",
        sort_order=2,
        is_visible=True,
    )
    _cover(r2, south="32.000000", north="32.200000", west="35.000000", east="35.200000")
    s2 = MenuSection.objects.create(
        restaurant=r2, name_ar="بيتزا", name_en="Pizza", sort_order=1, is_visible=True
    )
    p4 = MenuItem.objects.create(
        section=s2,
        name_ar="بيتزا متساوية ٣",
        name_en="Pizza Equal 3",
        description_ar="وصف",
        description_en="Desc",
        price_amount=Decimal("30.00"),
        currency="ILS",
        sort_order=1,
        is_visible=True,
    )
    p5 = MenuItem.objects.create(
        section=s2,
        name_ar="بيتزا فاخرة",
        name_en="Pizza Deluxe",
        description_ar="وصف",
        description_en="Desc",
        price_amount=Decimal("50.00"),
        currency="ILS",
        sort_order=2,
        is_visible=True,
    )
    return {"r1": r1, "r2": r2, "p1": p1, "p2": p2, "p3": p3, "p4": p4, "p5": p5}


@pytest.mark.django_db
def test_equal_prices_span_pages_without_duplicates_or_gaps(client):
    seeded = _seed_catalog()

    page1 = read(
        client,
        DISCOVERY,
        params={"q": "Pizza", "sort": "price_asc", "limit": "2", "offset": "0"},
    )
    page2 = read(
        client,
        DISCOVERY,
        params={"q": "Pizza", "sort": "price_asc", "limit": "2", "offset": "2"},
    )
    page3 = read(
        client,
        DISCOVERY,
        params={"q": "Pizza", "sort": "price_asc", "limit": "2", "offset": "4"},
    )
    page4 = read(
        client,
        DISCOVERY,
        params={"q": "Pizza", "sort": "price_asc", "limit": "2", "offset": "6"},
    )

    assert page1["total"] == 7
    assert page1["has_more"] is True
    assert page2["has_more"] is True
    assert page3["has_more"] is True
    assert page4["has_more"] is False

    combined = page1["items"] + page2["items"] + page3["items"] + page4["items"]
    keys = [(item["type"], item["id"]) for item in combined]
    assert len(keys) == len(set(keys)) == 7

    # Products come first ordered by price, equal 30.00 items keep stable sort order, restaurants last.
    assert [item["id"] for item in combined[:5]] == [
        str(seeded["p1"].pk),
        str(seeded["p2"].pk),
        str(seeded["p3"].pk),
        str(seeded["p4"].pk),
        str(seeded["p5"].pk),
    ]
    assert [item["type"] for item in combined[5:]] == ["restaurant", "restaurant"]

    # Descending order is also deterministic and puts 50.00 first.
    desc = read(
        client,
        DISCOVERY,
        params={"q": "Pizza", "sort": "price_desc", "limit": "5", "offset": "0"},
    )
    assert desc["items"][0]["id"] == str(seeded["p5"].pk)
    assert desc["items"][-1]["id"] == str(seeded["p1"].pk)
    assert desc["has_more"] is True


@pytest.mark.django_db
def test_price_boundaries_filter_before_pagination_and_exclude_restaurants(client):
    seeded = _seed_catalog()

    exact = read(
        client,
        DISCOVERY,
        params={"q": "Pizza", "min_price": "30.00", "max_price": "30", "sort": "price_asc"},
    )
    assert exact["total"] == 3
    assert exact["has_more"] is False
    assert [item["id"] for item in exact["items"]] == [
        str(seeded["p2"].pk),
        str(seeded["p3"].pk),
        str(seeded["p4"].pk),
    ]
    assert all(item["type"] == "product" for item in exact["items"])

    lower = read(client, DISCOVERY, params={"q": "Pizza", "min_price": "50.00"})
    assert lower["total"] == 1
    assert lower["items"][0]["id"] == str(seeded["p5"].pk)

    upper = read(client, DISCOVERY, params={"q": "Pizza", "max_price": "20.00"})
    assert upper["total"] == 1
    assert upper["items"][0]["id"] == str(seeded["p1"].pk)

    empty = read(client, DISCOVERY, params={"q": "Pizza", "min_price": "100.00"})
    assert empty == {"items": [], "total": 0, "offset": 0, "limit": 20, "has_more": False}


@pytest.mark.django_db
def test_changed_coverage_updates_filtered_totals(client):
    seeded = _seed_catalog()

    near = read(
        client,
        DISCOVERY,
        params={
            "q": "Pizza",
            "latitude": "31.500000",
            "longitude": "34.500000",
            "min_price": "30.00",
            "max_price": "30.00",
        },
    )
    assert near["total"] == 2
    assert {item["id"] for item in near["items"]} == {
        str(seeded["p2"].pk),
        str(seeded["p3"].pk),
    }

    broad = read(
        client,
        DISCOVERY,
        params={"q": "Pizza", "min_price": "30.00", "max_price": "30.00"},
    )
    assert broad["total"] == 3

    uncovered = read(
        client,
        DISCOVERY,
        params={
            "q": "Pizza",
            "latitude": "10.000000",
            "longitude": "10.000000",
            "min_price": "30.00",
        },
    )
    assert uncovered == {"items": [], "total": 0, "offset": 0, "limit": 20, "has_more": False}


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("params", "code"),
    [
        ({"q": "Pizza", "min_price": "-1.00"}, "invalid_price"),
        ({"q": "Pizza", "max_price": "10.123"}, "invalid_price"),
        ({"q": "Pizza", "min_price": "40", "max_price": "30"}, "invalid_price"),
        ({"q": "Pizza", "sort": "rating"}, "invalid_sort"),
        ({"q": "Pizza", "sort": "newest"}, "invalid_sort"),
        ({"q": "Pizza", "offset": "-1"}, "invalid_offset"),
        ({"q": "Pizza", "offset": "10001"}, "invalid_offset"),
        ({"q": "Pizza", "offset": "abc"}, "invalid_offset"),
        ({"q": "Pizza", "offset": "9" * 4400}, "invalid_offset"),
        ({"q": "Pizza", "limit": "9" * 4400}, "invalid_limit"),
    ],
)
def test_invalid_filter_sort_and_pagination_params_return_400(client, params, code):
    data = read(client, DISCOVERY, status=400, params=params)
    assert data["error"]["code"] == code
