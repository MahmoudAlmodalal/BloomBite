"""Idempotent customer order placement."""

import json
import re
from collections import Counter
from datetime import datetime, timedelta
from decimal import Decimal
from hashlib import sha256

from django.conf import settings
from django.db import IntegrityError, OperationalError, transaction
from django.http import JsonResponse
from django.utils import timezone

from apps.accounts.addresses import address_error, saved_destination
from apps.accounts.core import endpoint, error
from apps.accounts.destinations import check_access
from apps.accounts.models import SavedAddress
from apps.cart.quotes import _diff_reasons, _fmt, _read_token, replacement_quote
from apps.cart.services import RepriceError, lock_cart, reprice, require_active_customer
from apps.catalog.models import Restaurant
from apps.catalog.selectors.restaurants import visible_restaurants
from apps.delivery.models import DeliveryOption
from apps.finance.terms import snapshot_order_terms
from apps.promotions.pricing import price_coupon

from .hosted import collection_options, start_attempt
from .models import PAYMENT_METHODS, Order, OrderEvent
from .payments import available_payment_methods
from .serializers import serialize_order

_ALLOWED_KEYS = {
    "quote_id",
    "payment_method",
    "submission_key",
    "notes",
    "save_method",
    "saved_method_id",
}
_REQUIRED_KEYS = {"quote_id", "payment_method", "submission_key"}
_SUBMISSION_KEY_RE = re.compile(r"^[a-zA-Z0-9_.:-]{1,128}$")
_PAYMENT_METHODS = tuple(key for key, _ in PAYMENT_METHODS)


def _canonical_fingerprint(quote_id, payment_method, notes, data):
    options = {key: data[key] for key in ("save_method", "saved_method_id") if key in data}
    canonical = json.dumps(
        {"notes": notes, "payment_method": payment_method, "quote_id": quote_id, **options},
        sort_keys=True,
        separators=(",", ":"),
    )
    return sha256(canonical.encode()).hexdigest()


def _line_key(line):
    picks = sorted((pick["group_id"], pick["choice_id"]) for pick in line.get("selections", []))
    return (line["item_id"], tuple(picks))


def clear_submitted_lines(cart_lines, submitted_lines):
    """Subtract submitted quantities from cart lines while preserving unsubmitted items."""
    to_remove = Counter()
    for line in submitted_lines:
        to_remove[_line_key(line)] += line["quantity"]

    remaining = []
    for line in cart_lines:
        key = _line_key(line)
        deduct = to_remove.get(key, 0)
        if deduct <= 0:
            remaining.append(line)
            continue
        old_qty = line["quantity"]
        new_qty = old_qty - deduct
        to_remove[key] = max(0, deduct - old_qty)
        if new_qty <= 0:
            continue
        updated = dict(line, quantity=new_qty)
        if "amount" in line and old_qty > 0:
            unit = Decimal(line["amount"]) / Decimal(old_qty)
            updated["amount"] = _fmt(unit * Decimal(new_qty))
        remaining.append(updated)
    return remaining


def _validate_payload(data):
    keys = set(data)
    if not _REQUIRED_KEYS.issubset(keys) or not keys.issubset(_ALLOWED_KEYS):
        return None
    quote_id = data.get("quote_id")
    payment_method = data.get("payment_method")
    submission_key = data.get("submission_key")
    notes = data.get("notes", "")
    if (
        not isinstance(quote_id, str)
        or not quote_id
        or payment_method not in _PAYMENT_METHODS
        or not isinstance(submission_key, str)
        or not _SUBMISSION_KEY_RE.fullmatch(submission_key)
        or not isinstance(notes, str)
        or len(notes) > 500
    ):
        return None
    return quote_id, payment_method, submission_key, notes


def _resolve_conflict(request, submission_key, fingerprint, quote_digest):
    existing = (
        Order.objects.prefetch_related("events")
        .filter(customer=request.identity, submission_key=submission_key)
        .first()
    )
    if existing is not None:
        if existing.request_fingerprint == fingerprint:
            return JsonResponse(
                {
                    **serialize_order(
                        existing, include_timeline=True, native=request.login_session.native
                    ),
                    "replayed": True,
                }
            )
        return error("idempotency_conflict", 409)
    if Order.objects.filter(quote_digest=quote_digest).exists():
        return error("quote_consumed", 409)
    return error("retry", 409)


def _create_order_atomic(request, quote_id, payment_method, submission_key, notes):
    fingerprint = _canonical_fingerprint(quote_id, payment_method, notes, request.data)
    quote_digest = sha256(quote_id.encode()).hexdigest()

    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)

        existing = (
            Order.objects.prefetch_related("events")
            .filter(customer=request.identity, submission_key=submission_key)
            .first()
        )
        if existing is not None:
            if existing.request_fingerprint == fingerprint:
                return JsonResponse(
                    {
                        **serialize_order(
                            existing, include_timeline=True, native=request.login_session.native
                        ),
                        "replayed": True,
                    }
                )
            return error("idempotency_conflict", 409)

        payload = _read_token(quote_id, request.identity.pk)
        if payload is None:
            return error("invalid_quote", 400)

        if Order.objects.filter(quote_digest=quote_digest).exists():
            return error("quote_consumed", 409)

        _, prev_terms, prev_option_id, prev_zone_rev = payload
        if prev_terms.get("reviewed") is not True:
            return error("quote_not_reviewed", 409)
        now = timezone.now()
        expires_at = datetime.fromisoformat(prev_terms["expires_at"])
        if expires_at <= now:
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
            return JsonResponse(
                {"error": "quote_stale", "reasons": ["address_changed"]}, status=409
            )

        denied = check_access(destination)
        if denied is not None:
            return JsonResponse(
                {"error": "quote_stale", "reasons": ["address_inaccessible"]}, status=409
            )

        restaurant_id = lines[0]["restaurant_id"]
        options = DeliveryOption.objects.filter(zone__restaurant__in=visible_restaurants())
        option = options.for_point(restaurant_id, destination["latitude"], destination["longitude"])
        if not option:
            return JsonResponse(
                {"error": "quote_stale", "reasons": ["coverage_changed"]}, status=409
            )
        if option.currency != lines[0]["currency"]:
            return JsonResponse(
                {"error": "quote_stale", "reasons": ["currency_changed"]}, status=409
            )

        subtotal = sum((Decimal(line["amount"]) for line in lines), Decimal("0.00"))
        fee = option.fee
        offer = price_coupon(
            prev_terms.get("coupon_code"), lines, option.currency, request.identity, lock=True
        )
        promotion = offer.get("promotion", {})
        discount = Decimal(promotion.get("discount", "0.00"))
        total = subtotal + fee - discount
        minimum_subtotal = option.minimum_subtotal
        shortfall = max(Decimal("0.00"), minimum_subtotal - subtotal)

        current_summary = {
            **offer,
            "discount": _fmt(discount),
            "revision": cart.revision,
            "address_id": prev_terms["address_id"],
            "address_revision": prev_terms["address_revision"],
            "lines": lines,
            "mode": option.mode,
            "fee": _fmt(fee),
            "minimum_subtotal": _fmt(minimum_subtotal),
            "currency": option.currency,
        }
        reasons = _diff_reasons(
            prev_terms,
            prev_option_id,
            prev_zone_rev,
            current_summary,
            option.pk,
            option.zone.revision,
        )
        if reasons:
            if "promotion_changed" in reasons:
                return replacement_quote(request, prev_terms, reasons)
            return JsonResponse({"error": "quote_stale", "reasons": reasons}, status=409)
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

        # Receipt replays above survive configuration changes. New orders must
        # use a method both offered at review and still available on this route.
        methods = available_payment_methods(
            option.currency,
            native=request.login_session.native,
            apple_pay_route=prev_terms.get("apple_pay_route"),
        )
        if (
            payment_method not in prev_terms.get("payment_methods", [])
            or payment_method not in methods
        ):
            code = (
                "cash_unavailable"
                if payment_method == "cash_on_delivery"
                else "payment_unavailable"
            )
            return error(code, 409)

        collection = collection_options(request.identity, request.data)
        if collection is None:
            return error("payment_unavailable", 409)
        restaurant = Restaurant.objects.get(pk=restaurant_id)
        saved_addr = (
            SavedAddress.objects.filter(owner=request.identity, pk=prev_terms["address_id"])
            .only("id", "name")
            .first()
        )
        destination_snapshot = {
            "address_id": prev_terms["address_id"],
            "name": saved_addr.name if saved_addr is not None else "",
            "address": destination["address"],
            "instructions": destination["instructions"],
            "latitude": destination["latitude"],
            "longitude": destination["longitude"],
        }

        if payment_method == "cash_on_delivery":
            order_status = "awaiting_acceptance"
            payment_status = "cash_due"
            acceptance_deadline_at = now + timedelta(
                seconds=settings.ORDER_ACCEPTANCE_TIMEOUT_SECONDS
            )
        else:
            order_status = "awaiting_payment"
            payment_status = "pending_payment"
            acceptance_deadline_at = None

        order = Order.objects.create(
            customer=request.identity,
            restaurant=restaurant,
            submission_key=submission_key,
            request_fingerprint=fingerprint,
            quote_digest=quote_digest,
            payment_method=payment_method,
            order_status=order_status,
            delivery_status="pending",
            payment_status=payment_status,
            notes=notes,
            restaurant_name={"en": restaurant.name_en, "ar": restaurant.name_ar},
            restaurant_slug=restaurant.slug,
            lines=lines,
            destination=destination_snapshot,
            fulfillment_mode=option.mode,
            subtotal=subtotal,
            fee=fee,
            discount=discount,
            promotion=promotion,
            total=total,
            minimum_subtotal=minimum_subtotal,
            currency=option.currency,
            acceptance_deadline_at=acceptance_deadline_at,
        )
        snapshot_order_terms(order, at=now)
        if order_status == "awaiting_payment":
            start_attempt(order, expires_at, prev_terms.get("apple_pay_route"), collection)
        OrderEvent.objects.create(
            order=order,
            event_type="placed",
            from_status="",
            to_status=order.order_status,
            actor=request.identity,
            actor_role="customer",
            reason="",
            metadata={"payment_method": payment_method},
        )

        cart.lines = clear_submitted_lines(cart.lines, lines)
        cart.revision += 1
        cart.save(update_fields=["lines", "revision"])

        return JsonResponse(
            {
                **serialize_order(
                    order, include_timeline=True, native=request.login_session.native
                ),
                "replayed": False,
            },
            status=201,
        )


def handle_place_order(request):
    parsed = _validate_payload(request.data)
    if parsed is None:
        return error("invalid_order", 400)
    quote_id, payment_method, submission_key, notes = parsed
    fingerprint = _canonical_fingerprint(quote_id, payment_method, notes, request.data)
    quote_digest = sha256(quote_id.encode()).hexdigest()

    try:
        return _create_order_atomic(request, quote_id, payment_method, submission_key, notes)
    except IntegrityError:
        return _resolve_conflict(request, submission_key, fingerprint, quote_digest)
    except OperationalError as exc:
        if getattr(exc.__cause__, "sqlstate", None) in ("40001", "40P01"):
            # A competing reservation can invalidate the repeatable-read snapshot.
            # Recheck in a fresh transaction, including the original idempotency key.
            token = _read_token(quote_id, request.identity.pk)
            if token and token[1].get("promotion"):
                try:
                    return _create_order_atomic(
                        request, quote_id, payment_method, submission_key, notes
                    )
                except IntegrityError:
                    return _resolve_conflict(request, submission_key, fingerprint, quote_digest)
            return _resolve_conflict(request, submission_key, fingerprint, quote_digest)
        raise


@endpoint(("POST",), access="customer")
def place_order(request):
    return handle_place_order(request)
