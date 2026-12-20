"""Reorder past orders by revalidating every line against today's live catalog."""

from decimal import Decimal, InvalidOperation
from uuid import UUID

from django.conf import settings
from django.db import IntegrityError, OperationalError, transaction
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_exempt

from apps.accounts.core import endpoint, error
from apps.cart.services import RepriceError, lock_cart, reprice, require_active_customer
from apps.catalog.selectors.restaurants import published_items
from apps.catalog.services.availability import availability
from apps.catalog.services.choices import calculate

from .models import Order

_CONFLICT_SQLSTATES = ("40001", "40P01")


def _parse_order_id(raw_id):
    if isinstance(raw_id, UUID):
        return raw_id
    try:
        return UUID(str(raw_id))
    except (ValueError, TypeError, AttributeError):
        return None


def _parse_payload(data):
    if not isinstance(data, dict) or not set(data).issubset({"replace_cart"}):
        return None
    if "replace_cart" not in data:
        return False
    replace_cart = data["replace_cart"]
    if type(replace_cart) is not bool:
        return None
    return replace_cart


def _to_raw_line(line):
    return {
        "restaurant_id": line["restaurant_id"],
        "item_id": line["item_id"],
        "quantity": line["quantity"],
        "selections": line["selections"],
    }


def _amounts_equal(previous_amount, current_amount: Decimal) -> bool:
    if previous_amount is None:
        return True
    try:
        return Decimal(str(previous_amount)) == current_amount
    except (InvalidOperation, ValueError, TypeError):
        return str(previous_amount) == format(current_amount, ".2f")


def _skipped_entry(line, reason: str):
    return {
        "item_id": line.get("item_id", ""),
        "name": line.get("name", {}),
        "reason": reason,
    }


def _reorder_atomic(request, parsed_id, replace_cart):
    if not require_active_customer(request):
        return error("unauthorized", 401)

    if parsed_id is None:
        return error("order_not_found", 404)

    order = (
        Order.objects.select_related("restaurant")
        .filter(pk=parsed_id, customer=request.identity)
        .first()
    )
    if order is None:
        return error("order_not_found", 404)
    if order.order_status == "awaiting_payment":
        return error("payment_unresolved", 409)

    cart = lock_cart(request)
    restaurant_id = str(order.restaurant_id)

    if (
        cart.lines
        and cart.lines[0].get("restaurant_id") != restaurant_id
        and not replace_cart
    ):
        return JsonResponse(
            {
                "error": "cart_restaurant_conflict",
                "current_restaurant_id": cart.lines[0].get("restaurant_id"),
                "order_restaurant_id": restaurant_id,
            },
            status=409,
        )

    restaurant = order.restaurant
    restaurant_visible = restaurant.is_visible and not restaurant.suspended
    status = availability(restaurant) if restaurant_visible else None
    if not restaurant_visible or not status["open"] or status["paused"]:
        skipped = [_skipped_entry(line, "restaurant_unavailable") for line in order.lines]
        return JsonResponse(
            {
                "error": "restaurant_unavailable",
                "added": [],
                "skipped": skipped,
                "repriced": [],
            },
            status=409,
        )

    live_items = {
        str(item.id): item
        for item in published_items()
        .select_related("section__restaurant")
        .filter(section__restaurant_id=order.restaurant_id)
    }
    sold_out_ids = set(status["sold_out"])

    added_raw_lines = []
    skipped = []
    repriced = []
    batch_currency = None

    for line in order.lines:
        item_id = line.get("item_id")
        item = live_items.get(item_id)
        if item is None:
            skipped.append(_skipped_entry(line, "item_unavailable"))
            continue

        if item_id in sold_out_ids:
            skipped.append(_skipped_entry(line, "sold_out"))
            continue

        prev_currency = line.get("currency")
        if (
            item.currency not in settings.CATALOG_CURRENCIES
            or (order.currency and item.currency != order.currency)
            or (prev_currency and item.currency != prev_currency)
            or (batch_currency is not None and item.currency != batch_currency)
        ):
            skipped.append(_skipped_entry(line, "currency_mismatch"))
            continue

        qty = line.get("quantity")
        selections = line.get("selections")
        try:
            current_amount = calculate(item, {"quantity": qty, "selections": selections})
        except ValueError:
            skipped.append(_skipped_entry(line, "option_unavailable"))
            continue

        batch_currency = item.currency
        current_amount_str = format(current_amount, ".2f")
        previous_amount = line.get("amount")

        added_raw_lines.append(
            {
                "restaurant_id": restaurant_id,
                "item_id": item_id,
                "quantity": qty,
                "selections": selections,
            }
        )

        if not _amounts_equal(previous_amount, current_amount):
            repriced.append(
                {
                    "item_id": item_id,
                    "name": {"en": item.name_en, "ar": item.name_ar},
                    "previous_amount": str(previous_amount),
                    "current_amount": current_amount_str,
                    "currency": item.currency,
                }
            )

    if not added_raw_lines:
        return JsonResponse(
            {
                "error": "no_available_items",
                "added": [],
                "skipped": skipped,
                "repriced": [],
            },
            status=409,
        )

    same_restaurant = bool(cart.lines and cart.lines[0].get("restaurant_id") == restaurant_id)
    if replace_cart or not same_restaurant:
        candidate_raw = added_raw_lines
    else:
        candidate_raw = [_to_raw_line(line) for line in cart.lines] + added_raw_lines

    try:
        next_lines = reprice(candidate_raw)
        added_live_lines = reprice(added_raw_lines)
    except (RepriceError, ValueError):
        return error("cart_unavailable", 409)

    cart.lines = next_lines
    cart.revision += 1
    cart.save(force_insert=cart.revision == 1)

    return JsonResponse(
        {
            "cart": {"revision": cart.revision, "lines": cart.lines},
            "added": added_live_lines,
            "skipped": skipped,
            "repriced": repriced,
        },
        status=200,
    )


@endpoint(("POST",), access="customer")
def _reorder_endpoint(request):
    replace_cart = _parse_payload(request.data)
    if replace_cart is None:
        return error("invalid_payload", 400)

    order_id = getattr(request, "_order_id", None)
    if order_id is None and request.resolver_match is not None:
        order_id = request.resolver_match.kwargs.get("order_id")
    parsed_id = _parse_order_id(order_id)

    try:
        with transaction.atomic():
            return _reorder_atomic(request, parsed_id, replace_cart)
    except IntegrityError:
        return error("conflict", 409)
    except OperationalError as exc:
        if getattr(exc.__cause__, "sqlstate", None) in _CONFLICT_SQLSTATES:
            return error("conflict", 409)
        raise


@csrf_exempt
@never_cache
def reorder_order(request, order_id):
    """Validate a past order against live menu availability and prices into the cart."""
    request._order_id = order_id
    return _reorder_endpoint(request)
