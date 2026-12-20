"""Anonymous public rating summaries and published reviews endpoints."""

import re
from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID

from django.db import transaction
from django.db.models import Count
from django.http import JsonResponse
from django.urls import path

from apps.accounts.core import endpoint, error
from apps.catalog.selectors.restaurants import visible_restaurants

from .models import Review

_UUID_PATTERN = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)
_SLUG_PATTERN = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
_RATING_PATTERN = re.compile(r"^[1-5]$")


def _iso(value):
    return value.isoformat() if value is not None else None


def _build_summary(restaurant, counts_by_rating):
    distribution = {str(star): int(counts_by_rating.get(star, 0)) for star in range(1, 6)}
    total_count = sum(distribution.values())
    if total_count:
        total_score = sum(star * distribution[str(star)] for star in range(1, 6))
        average = float(
            (Decimal(total_score) / Decimal(total_count)).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )
        )
    else:
        average = None
    return {
        "restaurant_id": str(restaurant.id),
        "slug": restaurant.slug,
        "count": total_count,
        "average": average,
        "distribution": distribution,
    }


def _serialize_public_review(row):
    return {
        "id": str(row["id"]),
        "restaurant_id": str(row["restaurant_id"]),
        "rating": row["rating"],
        "text": row["text"],
        **({"has_photo": True} if row["photo__status"] == "approved" else {}),
        **({"reply": row["reply__text"]} if row["reply__text"] else {}),
        "published_at": _iso(row["published_at"]),
        "created_at": _iso(row["created_at"]),
    }


def _single_param(request, key):
    values = request.GET.getlist(key)
    if not values:
        return None, True
    if len(values) != 1:
        return None, False
    return values[0], True


def _resolve_restaurant(request):
    slug, slug_ok = _single_param(request, "slug")
    raw_id, id_ok = _single_param(request, "restaurant_id")
    if not slug_ok or not id_ok or (slug is None) == (raw_id is None):
        return None, error("invalid_restaurant", 400)
    qs = visible_restaurants()
    if slug is not None:
        if len(slug) > 80 or not _SLUG_PATTERN.match(slug):
            return None, error("invalid_restaurant", 400)
        restaurant = qs.filter(slug=slug).first()
    else:
        if not _UUID_PATTERN.match(raw_id):
            return None, error("invalid_restaurant", 400)
        try:
            restaurant_id = UUID(raw_id)
        except ValueError:
            return None, error("invalid_restaurant", 400)
        restaurant = qs.filter(pk=restaurant_id).first()
    if restaurant is None:
        return None, error("restaurant_not_found", 404)
    return restaurant, None


def _parse_rating(request):
    raw, ok = _single_param(request, "rating")
    if not ok:
        return None, error("invalid_rating", 400)
    if raw is None:
        return None, None
    if not _RATING_PATTERN.match(raw):
        return None, error("invalid_rating", 400)
    return int(raw), None


@endpoint(method="GET", access="public")
def public_ratings(request):
    with transaction.atomic():
        restaurants = list(visible_restaurants())
        rows = (
            Review.objects.filter(
                restaurant__in=restaurants,
                status=Review.Status.PUBLISHED,
            )
            .values("restaurant_id", "rating")
            .annotate(count=Count("id"))
        )
    grouped = {}
    for row in rows:
        grouped.setdefault(row["restaurant_id"], {})[row["rating"]] = row["count"]
    return JsonResponse(
        {
            "items": [
                _build_summary(restaurant, grouped.get(restaurant.id, {}))
                for restaurant in restaurants
            ]
        }
    )


@endpoint(method="GET", access="public")
def public_reviews(request):
    rating_filter, rating_err = _parse_rating(request)
    if rating_err is not None:
        return rating_err
    with transaction.atomic():
        restaurant, rest_err = _resolve_restaurant(request)
        if rest_err is not None:
            return rest_err
        published = Review.objects.filter(
            restaurant=restaurant,
            status=Review.Status.PUBLISHED,
        )
        counts_rows = published.values("rating").annotate(count=Count("id"))
        counts_by_rating = {row["rating"]: row["count"] for row in counts_rows}
        filtered = published if rating_filter is None else published.filter(rating=rating_filter)
        review_rows = list(
            filtered.order_by("-created_at", "-id").values(
                "id",
                "restaurant_id",
                "rating",
                "text",
                "published_at",
                "photo__status",
                "reply__text",
                "created_at",
            )
        )
    return JsonResponse(
        {
            "restaurant": {
                "id": str(restaurant.id),
                "slug": restaurant.slug,
                "name": {"ar": restaurant.name_ar, "en": restaurant.name_en},
            },
            "summary": _build_summary(restaurant, counts_by_rating),
            "filter": {"rating": rating_filter},
            "filtered_count": len(review_rows),
            "reviews": [_serialize_public_review(row) for row in review_rows],
        }
    )


urlpatterns = [
    path("account/public-ratings", public_ratings),
    path("account/public-reviews", public_reviews),
]
