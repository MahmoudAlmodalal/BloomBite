"""Owner-scoped review listing and single restaurant-attributed reply endpoints."""

import re
from uuid import UUID

from django.db import IntegrityError, transaction
from django.http import JsonResponse

from apps.accounts.core import endpoint, error, require_scope
from apps.reviews.models import Review

from .models import ReviewReply

_UUID_PATTERN = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)
_ALLOWED_FIELDS = frozenset({"grant_id", "review_id", "text"})
_MAX_TEXT_LENGTH = 1000


def _iso(value):
    return value.isoformat() if value is not None else None


def _json(payload, status=200):
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


def _parse_review_id(raw):
    if not isinstance(raw, str) or not _UUID_PATTERN.match(raw):
        return None
    try:
        return UUID(raw)
    except ValueError:
        return None


def serialize_reply(reply, restaurant=None):
    target = restaurant if restaurant is not None else reply.restaurant
    return {
        "id": str(reply.id),
        "review_id": str(reply.review_id),
        "restaurant_id": str(target.id),
        "restaurant_name": {"ar": target.name_ar, "en": target.name_en},
        "text": reply.text,
        "created_at": _iso(reply.created_at),
        "updated_at": _iso(reply.updated_at),
    }


def _serialize_owner_review(review, restaurant):
    try:
        reply = review.reply
    except ReviewReply.DoesNotExist:
        reply = None
    return {
        "id": str(review.id),
        "rating": review.rating,
        "text": review.text,
        "published_at": _iso(review.published_at),
        "created_at": _iso(review.created_at),
        "reply": serialize_reply(reply, restaurant) if reply is not None else None,
    }


def _existing_reply_response(existing, restaurant, text):
    payload = serialize_reply(existing, restaurant)
    if existing.text == text:
        return _json({"reply": payload}, status=200)
    return _json({"error": "reply_exists", "reply": payload}, status=409)


@endpoint(method="GET", access="restaurant")
@transaction.atomic
def owner_reviews(request):
    denied = require_scope(request, "owner")
    if denied is not None:
        return denied
    if set(request.GET.keys()) != {"grant_id"} or len(request.GET.getlist("grant_id")) != 1:
        return error("invalid", 400)
    restaurant = request.login_session.grant.restaurant
    if restaurant is None:
        return error("forbidden", 403)
    reviews = (
        Review.objects.filter(
            restaurant=restaurant,
            status=Review.Status.PUBLISHED,
        )
        .select_related("reply")
        .order_by("-created_at", "-id")
    )
    return _json(
        {
            "restaurant": {
                "id": str(restaurant.id),
                "slug": restaurant.slug,
                "name": {"ar": restaurant.name_ar, "en": restaurant.name_en},
            },
            "reviews": [_serialize_owner_review(review, restaurant) for review in reviews],
        }
    )


@endpoint(method="POST", access="restaurant")
def submit_reply(request):
    review_id = None
    restaurant_id = None
    text = None
    try:
        with transaction.atomic():
            denied = require_scope(request, "owner")
            if denied is not None:
                return denied
            if request.GET or request.content_type != "application/json":
                return error("invalid_payload", 400)
            data = request.data
            if set(data.keys()) != _ALLOWED_FIELDS:
                return error("invalid_payload", 400)

            review_id = _parse_review_id(data.get("review_id"))
            if review_id is None:
                return error("invalid_review_id", 400)

            raw_text = data.get("text")
            if not isinstance(raw_text, str):
                return error("invalid_text", 400)
            text = raw_text.strip()
            if not text or len(text) > _MAX_TEXT_LENGTH:
                return error("invalid_text", 400)

            restaurant = request.login_session.grant.restaurant
            if restaurant is None:
                return error("forbidden", 403)
            restaurant_id = restaurant.pk

            review = (
                Review.objects.select_for_update()
                .filter(
                    pk=review_id,
                    restaurant=restaurant,
                    status=Review.Status.PUBLISHED,
                )
                .first()
            )
            if review is None:
                return error("review_not_found", 404)

            existing = ReviewReply.objects.filter(review=review).first()
            if existing is not None:
                return _existing_reply_response(existing, restaurant, text)

            reply = ReviewReply.objects.create(
                review=review,
                restaurant=restaurant,
                author=request.identity,
                text=text,
            )
            return _json({"reply": serialize_reply(reply, restaurant)}, status=201)
    except IntegrityError:
        existing = (
            ReviewReply.objects.select_related("restaurant")
            .filter(
                review_id=review_id,
                restaurant_id=restaurant_id,
                review__status=Review.Status.PUBLISHED,
            )
            .first()
        )
        if existing is not None:
            return _existing_reply_response(existing, existing.restaurant, text)
        return error("conflict", 409)
