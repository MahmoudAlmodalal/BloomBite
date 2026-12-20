"""Customer-facing order review read and submission endpoints."""

import re
from uuid import UUID

from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.utils import timezone

from apps.accounts.core import endpoint, error
from apps.cart.services import require_active_customer
from apps.orders.models import Order

from .models import Review
from .serializers import serialize_review

_UUID_PATTERN = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)
_ALLOWED_FIELDS = frozenset({"order_id", "rating", "text"})
_MAX_TEXT_LENGTH = 1000


def _parse_order_id(raw):
    if not isinstance(raw, str) or not _UUID_PATTERN.match(raw):
        return None
    try:
        return UUID(raw)
    except ValueError:
        return None


def _is_delivered(order):
    return order.order_status == "delivered" and order.delivery_status == "delivered"


def _review_exists_response(existing):
    return JsonResponse(
        {"error": "review_exists", "review": serialize_review(existing)},
        status=409,
    )


def _parse_submission(request):
    if request.content_type != "application/json":
        return None, error("invalid_payload", 400)
    data = request.data
    if not set(data).issubset(_ALLOWED_FIELDS):
        return None, error("invalid_payload", 400)

    order_id = _parse_order_id(data.get("order_id"))
    if order_id is None:
        return None, error("invalid_order_id", 400)

    rating = data.get("rating")
    if type(rating) is not int or not 1 <= rating <= 5:
        return None, error("invalid_rating", 400)

    if "text" not in data or data["text"] is None:
        text = ""
    elif not isinstance(data["text"], str):
        return None, error("invalid_text", 400)
    else:
        text = data["text"].strip()
        if len(text) > _MAX_TEXT_LENGTH:
            return None, error("invalid_text", 400)

    return (order_id, rating, text), None


def _get_review(request):
    order_ids = request.GET.getlist("order_id")
    if len(order_ids) != 1:
        return error("invalid_order_id", 400)
    order_id = _parse_order_id(order_ids[0])
    if order_id is None:
        return error("invalid_order_id", 400)
    if set(request.GET.keys()) != {"order_id"}:
        return error("invalid_payload", 400)

    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)
        order = Order.objects.filter(pk=order_id, customer=request.identity).first()
        if order is None:
            return error("order_not_found", 404)
        review = Review.objects.filter(order=order, customer=request.identity).first()

    return JsonResponse(
        {
            "order_id": str(order.id),
            "restaurant_id": str(order.restaurant_id),
            "eligible": _is_delivered(order) and review is None,
            "review": serialize_review(review) if review is not None else None,
        }
    )


def _create_review(request):
    parsed, err = _parse_submission(request)
    if err is not None:
        return err
    order_id, rating, text = parsed

    try:
        with transaction.atomic():
            if not require_active_customer(request):
                return error("unauthorized", 401)
            order = (
                Order.objects.select_for_update()
                .filter(pk=order_id, customer=request.identity)
                .first()
            )
            if order is None:
                return error("order_not_found", 404)
            if not _is_delivered(order):
                return JsonResponse(
                    {"error": "order_not_delivered", "order_status": order.order_status},
                    status=409,
                )
            existing = Review.objects.filter(order=order).first()
            if existing is not None:
                return _review_exists_response(existing)
            review = Review.objects.create(
                order=order,
                customer=order.customer,
                restaurant=order.restaurant,
                rating=rating,
                text=text,
                status=Review.Status.PUBLISHED,
                published_at=timezone.now(),
            )
        return JsonResponse({"review": serialize_review(review)}, status=201)
    except IntegrityError:
        existing = Review.objects.filter(order_id=order_id, customer=request.identity).first()
        if existing is not None:
            return _review_exists_response(existing)
        return error("conflict", 409)


@endpoint(("GET", "POST"), access="customer")
def account_reviews(request):
    if request.method == "GET":
        return _get_review(request)
    return _create_review(request)
