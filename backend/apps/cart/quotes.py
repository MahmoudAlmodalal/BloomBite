"""Price a customer's meal and delivery in one consistent database snapshot."""

from datetime import datetime, timedelta
from decimal import Decimal

from django.core import signing
from django.db import transaction
from django.http import JsonResponse
from django.urls import path
from django.utils import timezone

from apps.accounts.addresses import address_error, saved_destination
from apps.accounts.core import endpoint, error
from apps.accounts.destinations import check_access
from apps.catalog.selectors.restaurants import visible_restaurants
from apps.delivery.models import DeliveryOption
from apps.orders.payments import available_payment_methods
from apps.promotions.pricing import price_coupon
from apps.rollout.policy import may_order

from .services import RepriceError, lock_cart, reprice, require_active_customer

SALT = "cart.checkout"
QUOTE_TTL = timedelta(minutes=10)
_ALLOWED_QUOTE_KEYS = {"revision", "address_id", "address_revision"}
_OPTIONAL_QUOTE_KEYS = {"previous_quote_id", "coupon_code"}


def _fmt(amount: Decimal) -> str:
    return format(amount, ".2f")


def _public_terms(terms):
    """Strip private funding allocations before sending quote terms over HTTP."""
    return {k: v for k, v in terms.items() if k != "promotion"}


def _pricing_snapshot(lines):
    return [
        (
            line.get("item_id"),
            line.get("selections"),
            line.get("quantity"),
            line.get("amount"),
            line.get("currency"),
        )
        for line in lines
    ]


def _build_terms(
    request, revision, address_id, address_revision, previous_quote_id=None, coupon_code=None
):
    cart = lock_cart(request)
    if not cart.lines:
        return None, error("empty_cart", 400)
    if revision != cart.revision:
        return None, error("stale_cart", 409)
    try:
        lines = reprice(cart.lines)
    except ValueError:
        return None, error("cart_unavailable", 409)
    try:
        destination = saved_destination(request, address_id, address_revision)
    except ValueError as exc:
        return None, address_error(str(exc))
    denied = check_access(destination)
    if denied is not None:
        return None, denied

    restaurant_id = lines[0]["restaurant_id"]
    options = DeliveryOption.objects.filter(zone__restaurant__in=visible_restaurants())
    option = options.for_point(restaurant_id, destination["latitude"], destination["longitude"])
    if not may_order(option, request.identity):
        return None, JsonResponse(
            {"error": "unsupported_destination", "reasons": ["coverage_changed"]}, status=409
        )
    if option.currency != lines[0]["currency"]:
        return None, error("currency_mismatch", 409)

    subtotal = sum((Decimal(line["amount"]) for line in lines), Decimal("0.00"))
    fee = option.fee
    promo_result = price_coupon(coupon_code, lines, option.currency, request.identity)
    promotion = promo_result.get("promotion")
    discount = Decimal(promotion["discount"]) if promotion else Decimal("0.00")
    total = subtotal + fee - discount
    minimum_subtotal = option.minimum_subtotal
    shortfall = max(Decimal("0.00"), minimum_subtotal - subtotal)

    price_changed = _pricing_snapshot(lines) != _pricing_snapshot(cart.lines)
    reasons = ["price_changed"] if price_changed else []
    if previous_quote_id is not None:
        prev = _read_token(previous_quote_id, request.identity.pk)
        if prev is not None:
            _, prev_terms, prev_option_id, prev_zone_rev = prev
            reasons = _diff_reasons(
                prev_terms,
                prev_option_id,
                prev_zone_rev,
                {
                    "revision": cart.revision,
                    "address_id": address_id,
                    "address_revision": address_revision,
                    "lines": lines,
                    "mode": option.mode,
                    "fee": _fmt(fee),
                    "discount": _fmt(discount),
                    "minimum_subtotal": _fmt(minimum_subtotal),
                    "currency": option.currency,
                    **promo_result,
                },
                option.pk,
                option.zone.revision,
            )
            if not reasons and price_changed:
                reasons.append("price_changed")

    terms = {
        "revision": cart.revision,
        "address_id": address_id,
        "address_revision": address_revision,
        "restaurant_id": restaurant_id,
        "lines": lines,
        "changed": bool(reasons),
        "reasons": reasons,
        "mode": option.mode,
        "subtotal": _fmt(subtotal),
        "fee": _fmt(fee),
        "discount": _fmt(discount),
        "total": _fmt(total),
        "minimum_subtotal": _fmt(minimum_subtotal),
        "shortfall": _fmt(shortfall),
        "currency": option.currency,
        "expires_at": (timezone.now() + QUOTE_TTL).isoformat(),
        **promo_result,
    }
    token = signing.dumps([request.identity.pk, terms, option.pk, option.zone.revision], salt=SALT)
    return (terms, option, token), None


def _read_token(token, user_pk):
    if not isinstance(token, str) or not token:
        return None
    try:
        payload = signing.loads(token, salt=SALT)
    except signing.BadSignature:
        return None
    if not isinstance(payload, list) or len(payload) != 4:
        return None
    if payload[0] != user_pk:
        return None
    return payload


def _diff_reasons(prev_terms, prev_option_id, prev_zone_rev, current, option_id, zone_rev):
    reasons = []
    if prev_terms.get("revision") != current["revision"]:
        reasons.append("cart_changed")
    if (
        prev_terms.get("address_id") != current["address_id"]
        or prev_terms.get("address_revision") != current["address_revision"]
    ):
        reasons.append("address_changed")
    prev_lines = prev_terms.get("lines", [])
    curr_lines = current["lines"]
    prev_keys = [(line["item_id"], line["selections"], line["quantity"]) for line in prev_lines]
    curr_keys = [(line["item_id"], line["selections"], line["quantity"]) for line in curr_lines]
    if prev_keys != curr_keys:
        if "cart_changed" not in reasons:
            reasons.append("options_changed")
    else:
        for old_line, new_line in zip(prev_lines, curr_lines, strict=True):
            if (
                old_line["amount"] != new_line["amount"]
                or old_line["currency"] != new_line["currency"]
            ):
                reasons.append("price_changed")
                break
    if prev_terms.get("mode") != current["mode"]:
        reasons.append("mode_changed")
    if prev_terms.get("fee") != current["fee"]:
        reasons.append("fee_changed")
    if prev_terms.get("minimum_subtotal") != current["minimum_subtotal"]:
        reasons.append("minimum_changed")
    if prev_terms.get("currency") != current["currency"]:
        reasons.append("currency_changed")
    if (prev_option_id != option_id or prev_zone_rev != zone_rev) and not any(
        r in reasons for r in ("mode_changed", "fee_changed", "minimum_changed")
    ):
        reasons.append("coverage_changed")
    if any(k in current for k in ("discount", "coupon_code", "coupon_error", "promotion")) and (
        prev_terms.get("promotion") != current.get("promotion")
        or prev_terms.get("coupon_code") != current.get("coupon_code")
        or prev_terms.get("coupon_error") != current.get("coupon_error")
        or prev_terms.get("discount", "0.00") != current.get("discount", "0.00")
    ):
        reasons.append("promotion_changed")
    return reasons


def _replacement_response(request, prev_terms, reasons, cart, lines, option, promo_result):
    reasons = list(reasons)
    subtotal = sum((Decimal(line["amount"]) for line in lines), Decimal("0.00"))
    fee = option.fee
    promotion = promo_result.get("promotion")
    discount = Decimal(promotion["discount"]) if promotion else Decimal("0.00")
    total = subtotal + fee - discount
    minimum_subtotal = option.minimum_subtotal
    shortfall = max(Decimal("0.00"), minimum_subtotal - subtotal)
    replacement_terms = {
        "revision": cart.revision,
        "address_id": prev_terms["address_id"],
        "address_revision": prev_terms["address_revision"],
        "restaurant_id": lines[0]["restaurant_id"],
        "lines": lines,
        "changed": True,
        "reasons": reasons,
        "mode": option.mode,
        "subtotal": _fmt(subtotal),
        "fee": _fmt(fee),
        "discount": _fmt(discount),
        "total": _fmt(total),
        "minimum_subtotal": _fmt(minimum_subtotal),
        "shortfall": _fmt(shortfall),
        "currency": option.currency,
        "expires_at": (timezone.now() + QUOTE_TTL).isoformat(),
        **promo_result,
    }
    new_token = signing.dumps(
        [request.identity.pk, replacement_terms, option.pk, option.zone.revision], salt=SALT
    )
    return JsonResponse(
        {
            "error": "quote_stale",
            "reasons": reasons,
            "replacement": {
                **_public_terms(replacement_terms),
                "quote_id": new_token,
                "reviewed": False,
            },
        },
        status=409,
    )


def replacement_quote(request, prev_terms, reasons):
    """Build a 409 quote_stale response carrying a fresh unreviewed replacement quote."""
    reasons = list(reasons)
    cart = lock_cart(request)
    if not cart.lines:
        return JsonResponse({"error": "quote_stale", "reasons": reasons}, status=409)
    try:
        lines = reprice(cart.lines)
    except ValueError:
        return JsonResponse({"error": "quote_stale", "reasons": reasons}, status=409)
    try:
        destination = saved_destination(
            request, prev_terms["address_id"], prev_terms["address_revision"]
        )
    except ValueError as exc:
        if str(exc) == "unauthorized":
            return address_error("unauthorized")
        return JsonResponse({"error": "quote_stale", "reasons": reasons}, status=409)
    if check_access(destination) is not None:
        return JsonResponse({"error": "quote_stale", "reasons": reasons}, status=409)
    options = DeliveryOption.objects.filter(zone__restaurant__in=visible_restaurants())
    option = options.for_point(
        lines[0]["restaurant_id"], destination["latitude"], destination["longitude"]
    )
    if not may_order(option, request.identity) or option.currency != lines[0]["currency"]:
        return JsonResponse({"error": "quote_stale", "reasons": reasons}, status=409)
    promo_result = price_coupon(
        prev_terms.get("coupon_code"), lines, option.currency, request.identity
    )
    return _replacement_response(request, prev_terms, reasons, cart, lines, option, promo_result)


@endpoint(access="customer")
@transaction.atomic
def quote(request):
    data = request.data
    keys = set(data)
    if (
        not _ALLOWED_QUOTE_KEYS.issubset(keys)
        or not keys.issubset(_ALLOWED_QUOTE_KEYS | _OPTIONAL_QUOTE_KEYS)
        or type(data["revision"]) is not int
        or data["revision"] < 0
        or type(data["address_id"]) is not int
        or type(data["address_revision"]) is not int
    ):
        return error("invalid_quote", 400)
    prev = data.get("previous_quote_id")
    if prev is not None and not isinstance(prev, str):
        return error("invalid_quote", 400)
    coupon_code = data.get("coupon_code")
    if coupon_code is not None and not isinstance(coupon_code, str):
        return error("invalid_quote", 400)
    built, failure = _build_terms(
        request,
        data["revision"],
        data["address_id"],
        data["address_revision"],
        prev,
        coupon_code,
    )
    if failure is not None:
        return failure
    terms, _, token = built
    return JsonResponse({**_public_terms(terms), "quote_id": token, "reviewed": False})


@endpoint(access="customer")
@transaction.atomic
def review_quote(request):
    if not require_active_customer(request):
        return error("unauthorized", 401)
    data = request.data
    route = data.get("apple_pay_route")
    if (
        set(data) - {"quote_id", "apple_pay_route"}
        or not isinstance(data.get("quote_id"), str)
        or not data["quote_id"]
        or route not in (None, "ios", "web")
    ):
        return error("invalid_quote", 400)
    payload = _read_token(data["quote_id"], request.identity.pk)
    if payload is None:
        return error("invalid_quote", 400)
    _, prev_terms, prev_option_id, prev_zone_rev = payload
    expires_at = datetime.fromisoformat(prev_terms["expires_at"])
    if expires_at <= timezone.now():
        return JsonResponse({"error": "quote_expired", "reasons": ["expired"]}, status=409)

    cart = lock_cart(request)
    if not cart.lines:
        return JsonResponse({"error": "quote_stale", "reasons": ["cart_empty"]}, status=409)
    try:
        lines = reprice(cart.lines)
    except RepriceError as exc:
        return JsonResponse({"error": "quote_stale", "reasons": [exc.reason]}, status=409)
    except ValueError:
        return JsonResponse({"error": "quote_stale", "reasons": ["stock_changed"]}, status=409)
    try:
        destination = saved_destination(
            request, prev_terms["address_id"], prev_terms["address_revision"]
        )
    except ValueError as exc:
        if str(exc) == "unauthorized":
            return address_error("unauthorized")
        return JsonResponse({"error": "quote_stale", "reasons": ["address_changed"]}, status=409)
    denied = check_access(destination)
    if denied is not None:
        return JsonResponse(
            {"error": "quote_stale", "reasons": ["address_inaccessible"]}, status=409
        )
    restaurant_id = lines[0]["restaurant_id"]
    options = DeliveryOption.objects.filter(zone__restaurant__in=visible_restaurants())
    option = options.for_point(restaurant_id, destination["latitude"], destination["longitude"])
    if not may_order(option, request.identity):
        return JsonResponse({"error": "quote_stale", "reasons": ["coverage_changed"]}, status=409)
    if option.currency != lines[0]["currency"]:
        return JsonResponse({"error": "quote_stale", "reasons": ["currency_changed"]}, status=409)

    subtotal = sum((Decimal(line["amount"]) for line in lines), Decimal("0.00"))
    fee = option.fee
    promo_result = price_coupon(
        prev_terms.get("coupon_code"), lines, option.currency, request.identity
    )
    promotion = promo_result.get("promotion")
    discount = Decimal(promotion["discount"]) if promotion else Decimal("0.00")
    minimum_subtotal = option.minimum_subtotal
    shortfall = max(Decimal("0.00"), minimum_subtotal - subtotal)

    current_summary = {
        "revision": cart.revision,
        "address_id": prev_terms["address_id"],
        "address_revision": prev_terms["address_revision"],
        "lines": lines,
        "mode": option.mode,
        "fee": _fmt(fee),
        "discount": _fmt(discount),
        "minimum_subtotal": _fmt(minimum_subtotal),
        "currency": option.currency,
        **promo_result,
    }
    reasons = _diff_reasons(
        prev_terms, prev_option_id, prev_zone_rev, current_summary, option.pk, option.zone.revision
    )
    if reasons:
        return _replacement_response(
            request, prev_terms, reasons, cart, lines, option, promo_result
        )
    if shortfall > 0:
        return JsonResponse(
            {
                "error": "minimum_not_met",
                "minimum_subtotal": _fmt(minimum_subtotal),
                "shortfall": _fmt(shortfall),
                "reasons": ["minimum_not_met"],
            },
            status=409,
        )
    methods = available_payment_methods(
        option.currency, native=request.login_session.native, apple_pay_route=route
    )
    reviewed_terms = {
        **prev_terms,
        "reviewed": True,
        "payment_methods": methods,
        "apple_pay_route": route if "apple_pay" in methods else None,
    }
    reviewed_token = data["quote_id"]
    if reviewed_terms != prev_terms:
        reviewed_token = signing.dumps(
            [request.identity.pk, reviewed_terms, prev_option_id, prev_zone_rev], salt=SALT
        )
    return JsonResponse(
        {**_public_terms(reviewed_terms), "quote_id": reviewed_token, "reviewed": True}
    )


urlpatterns = [
    path("account/quote", quote),
    path("account/quote/review", review_quote),
]
