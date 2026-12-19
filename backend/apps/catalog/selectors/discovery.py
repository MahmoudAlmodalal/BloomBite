import re
import unicodedata
from decimal import Decimal

from django.db.models import Prefetch

from ..models import MenuItem, MenuSection, SoldOut
from ..services.availability import is_open
from .listings import (
    serialize_product_target,
    serialize_restaurant_target,
    serviceable_restaurant_ids,
)
from .restaurants import visible_restaurants

_ALEF_FORMS = str.maketrans(
    {
        "\u0623": "\u0627",
        "\u0625": "\u0627",
        "\u0622": "\u0627",
        "\u0671": "\u0627",
        "\u0672": "\u0627",
        "\u0673": "\u0627",
        "\u0675": "\u0627",
        "\u0649": "\u064a",
        "\u0629": "\u0647",
        "\u0624": "\u0648",
        "\u0626": "\u064a",
        **{chr(0x0660 + index): str(index) for index in range(10)},
        **{chr(0x06F0 + index): str(index) for index in range(10)},
    }
)
_MARKS = re.compile(r"[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]")
_COORDINATE = re.compile(r"-?[0-9]{1,3}(?:\.[0-9]{1,6})?")
_PRICE = re.compile(r"(?:0|[1-9][0-9]{0,9})(?:\.[0-9]{1,2})?")
_MAX_PRICE = Decimal("9999999999.99")
SORT_OPTIONS = ("relevance", "price_asc", "price_desc")


def normalize(value):
    text = unicodedata.normalize("NFKD", value).lower()
    text = "".join(char for char in text if not unicodedata.combining(char))
    text = _MARKS.sub("", text).replace("\u0640", "")
    text = text.translate(_ALEF_FORMS)
    text = "".join(char if char.isalnum() else " " for char in text)
    return " ".join(text.split())


def coordinate(value, limit):
    if not isinstance(value, str) or not _COORDINATE.fullmatch(value):
        raise ValueError("invalid_location")
    number = Decimal(value)
    if abs(number) > limit:
        raise ValueError("invalid_location")
    return number


def parse_price(value):
    if not isinstance(value, str) or not _PRICE.fullmatch(value):
        raise ValueError("invalid_price")
    number = Decimal(value).quantize(Decimal("0.01"))
    if number > _MAX_PRICE:
        raise ValueError("invalid_price")
    return number


def _score(query, tokens, names):
    if not query:
        return None
    best = None
    for name in names:
        normalized = normalize(name)
        words = normalized.split()
        if normalized == query:
            score = 0
        elif normalized.startswith(query):
            score = 1
        elif all(any(word.startswith(token) for word in words) for token in tokens):
            score = 2
        elif all(token in normalized for token in tokens):
            score = 3
        else:
            continue
        if best is None or score < best:
            best = score
    return best


def _items(restaurants):
    items = (
        MenuItem.objects.filter(is_visible=True)
        .select_related("soldout")
        .order_by("sort_order", "id")
    )
    sections = (
        MenuSection.objects.filter(is_visible=True)
        .order_by("sort_order", "id")
        .prefetch_related(Prefetch("items", queryset=items))
    )
    return restaurants.prefetch_related(Prefetch("sections", queryset=sections))


def _visible_restaurants(restaurant_ids):
    restaurants = visible_restaurants().filter(pk__in=restaurant_ids)
    return _items(
        restaurants.select_related("servicehours", "orderingpause").order_by("sort_order", "id")
    )


def _sold_out(restaurant_ids):
    return set(
        SoldOut.objects.filter(item__section__restaurant_id__in=restaurant_ids).values_list(
            "item_id", flat=True
        )
    )


def _sort_key(
    sort,
    *,
    score,
    is_product,
    price_amount,
    restaurant_order,
    section_order,
    item_order,
    rpk,
    spk,
    ipk,
):
    if sort == "price_asc":
        if is_product:
            return (
                0,
                price_amount,
                score,
                restaurant_order,
                section_order,
                item_order,
                rpk,
                spk,
                ipk,
            )
        return (1, Decimal(0), score, restaurant_order, 0, 0, rpk, "", "")
    if sort == "price_desc":
        if is_product:
            return (
                0,
                -price_amount,
                score,
                restaurant_order,
                section_order,
                item_order,
                rpk,
                spk,
                ipk,
            )
        return (1, Decimal(0), score, restaurant_order, 0, 0, rpk, "", "")
    return (
        score,
        1 if is_product else 0,
        restaurant_order,
        section_order,
        item_order,
        rpk,
        spk,
        ipk,
    )


def search_targets_page(
    query,
    *,
    latitude=None,
    longitude=None,
    min_price=None,
    max_price=None,
    sort="relevance",
    limit=20,
    offset=0,
):
    if sort not in SORT_OPTIONS:
        raise ValueError("invalid_sort")
    query = normalize(query)
    if not query:
        return {"items": [], "total": 0, "offset": offset, "limit": limit, "has_more": False}
    tokens = query.split()
    price_filtered = min_price is not None or max_price is not None
    restaurant_ids = list(
        visible_restaurants().order_by("sort_order", "id").values_list("pk", flat=True)
    )
    if latitude is not None:
        eligible = serviceable_restaurant_ids(latitude, longitude, restaurant_ids)
        restaurant_ids = [pk for pk in restaurant_ids if pk in eligible]
    if not restaurant_ids:
        return {"items": [], "total": 0, "offset": offset, "limit": limit, "has_more": False}
    sold_out = _sold_out(restaurant_ids)
    restaurants = list(_visible_restaurants(restaurant_ids))

    ranked = []
    for restaurant in restaurants:
        paused = hasattr(restaurant, "orderingpause")
        opened = is_open(restaurant)
        if not price_filtered:
            score = _score(query, tokens, [restaurant.name_ar, restaurant.name_en])
            if score is not None:
                ranked.append(
                    (
                        _sort_key(
                            sort,
                            score=score,
                            is_product=False,
                            price_amount=Decimal(0),
                            restaurant_order=restaurant.sort_order,
                            section_order=0,
                            item_order=0,
                            rpk=str(restaurant.pk),
                            spk="",
                            ipk="",
                        ),
                        serialize_restaurant_target(restaurant, opened=opened, paused=paused),
                    )
                )
        for section in restaurant.sections.all():
            for item in section.items.all():
                if min_price is not None and item.price_amount < min_price:
                    continue
                if max_price is not None and item.price_amount > max_price:
                    continue
                score = _score(query, tokens, [item.name_ar, item.name_en])
                if score is None:
                    continue
                ranked.append(
                    (
                        _sort_key(
                            sort,
                            score=score,
                            is_product=True,
                            price_amount=item.price_amount,
                            restaurant_order=restaurant.sort_order,
                            section_order=section.sort_order,
                            item_order=item.sort_order,
                            rpk=str(restaurant.pk),
                            spk=str(section.pk),
                            ipk=str(item.pk),
                        ),
                        serialize_product_target(
                            restaurant,
                            item,
                            opened=opened,
                            paused=paused,
                            in_stock=item.pk not in sold_out,
                        ),
                    )
                )
    ranked.sort(key=lambda entry: entry[0])
    total = len(ranked)
    page = [entry[1] for entry in ranked[offset : offset + limit]]
    return {
        "items": page,
        "total": total,
        "offset": offset,
        "limit": limit,
        "has_more": offset + len(page) < total,
    }
