import re
import unicodedata
from decimal import Decimal

from django.db.models import F, Prefetch

from apps.delivery.models import DeliveryOption

from ..models import MenuItem, MenuSection, SoldOut
from ..services.availability import is_open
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


def serviceable_restaurant_ids(latitude, longitude, restaurant_ids):
    return set(
        DeliveryOption.objects.available()
        .filter(
            zone__restaurant_id__in=restaurant_ids,
            mode=F("zone__selected_mode"),
            zone__south__lte=latitude,
            zone__north__gte=latitude,
            zone__west__lte=longitude,
            zone__east__gte=longitude,
        )
        .values_list("zone__restaurant_id", flat=True)
        .distinct()
    )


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


def search_targets(query, *, latitude=None, longitude=None, limit=20):
    query = normalize(query)
    if not query:
        return []
    tokens = query.split()
    restaurant_ids = list(
        visible_restaurants().order_by("sort_order", "id").values_list("pk", flat=True)
    )
    if latitude is not None:
        eligible = serviceable_restaurant_ids(latitude, longitude, restaurant_ids)
        restaurant_ids = [pk for pk in restaurant_ids if pk in eligible]
    if not restaurant_ids:
        return []
    sold_out = _sold_out(restaurant_ids)
    restaurants = list(_visible_restaurants(restaurant_ids))

    ranked = []
    for restaurant in restaurants:
        paused = hasattr(restaurant, "orderingpause")
        opened = is_open(restaurant)
        score = _score(query, tokens, [restaurant.name_ar, restaurant.name_en])
        if score is not None:
            ranked.append(
                (
                    (score, 0, restaurant.sort_order, 0, 0, str(restaurant.pk), "", ""),
                    {
                        "type": "restaurant",
                        "id": str(restaurant.pk),
                        "slug": restaurant.slug,
                        "name": {"ar": restaurant.name_ar, "en": restaurant.name_en},
                        "description": {
                            "ar": restaurant.description_ar,
                            "en": restaurant.description_en,
                        },
                        "image_url": restaurant.cover_url,
                        "availability": {"open": opened, "paused": paused},
                    },
                )
            )
        for section in restaurant.sections.all():
            for item in section.items.all():
                score = _score(query, tokens, [item.name_ar, item.name_en])
                if score is None:
                    continue
                ranked.append(
                    (
                        (
                            score,
                            1,
                            restaurant.sort_order,
                            section.sort_order,
                            item.sort_order,
                            str(restaurant.pk),
                            str(section.pk),
                            str(item.pk),
                        ),
                        {
                            "type": "product",
                            "id": str(item.pk),
                            "restaurant": {
                                "id": str(restaurant.pk),
                                "slug": restaurant.slug,
                                "name": {"ar": restaurant.name_ar, "en": restaurant.name_en},
                            },
                            "name": {"ar": item.name_ar, "en": item.name_en},
                            "description": {
                                "ar": item.description_ar,
                                "en": item.description_en,
                            },
                            "price": {
                                "amount": format(item.price_amount, ".2f"),
                                "currency": item.currency,
                            },
                            "image_url": item.image_url,
                            "availability": {
                                "open": opened,
                                "paused": paused,
                                "in_stock": item.pk not in sold_out,
                            },
                        },
                    )
                )
    ranked.sort(key=lambda entry: entry[0])
    return [entry[1] for entry in ranked[:limit]]
