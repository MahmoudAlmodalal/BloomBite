"""Authenticated status lookup and replacement after a confirmed failure."""

import json
from hashlib import sha256

from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt

from apps.accounts.core import endpoint, error
from apps.cart.services import require_active_customer
from apps.promotions.pricing import price_coupon
from apps.promotions.redemptions import reserve

from .hosted import (
    collection_options,
    current_attempt,
    eligible,
    payment_transaction,
    recheck,
    release,
    start_attempt,
)
from .models import Order
from .payments import available_payment_methods
from .placement import _SUBMISSION_KEY_RE
from .serializers import serialize_order


@csrf_exempt  # endpoint applies CSRF to cookie sessions and authenticates native bearer tokens.
def payment(request, order_id):
    @endpoint(("POST",), access="customer")
    @payment_transaction
    def dispatch(req):
        if not require_active_customer(req):
            return error("unauthorized", 401)
        order = Order.objects.select_for_update().filter(pk=order_id, customer=req.identity).first()
        if order is None:
            return error("order_not_found", 404)
        if req.data:
            denied = _replace(req, order)
            if denied is not None:
                return denied
        else:
            recheck(order)
        return JsonResponse(
            {
                "order": serialize_order(
                    order, include_timeline=True, native=req.login_session.native
                )
            }
        )

    return dispatch(request)


def _replace(request, order):
    data = request.data
    key = data.get("submission_key")
    method = data.get("payment_method")
    if (
        set(data) - {"payment_method", "submission_key", "save_method", "saved_method_id"}
        or not isinstance(method, str)
        or not isinstance(key, str)
        or not _SUBMISSION_KEY_RE.fullmatch(key)
    ):
        return error("invalid_retry")
    digest = sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()
    previous = order.payment_attempts.filter(retry_key=key).first()
    if previous is not None:
        return None if previous.retry_digest == digest else error("idempotency_conflict", 409)
    attempt = current_attempt(order)
    if (
        order.payment_status != "failed"
        or not attempt
        or attempt.status != "failed"
        or not eligible(order, attempt)
        or method
        not in available_payment_methods(
            order.currency,
            native=request.login_session.native,
            apple_pay_route=attempt.apple_pay_route,
        )
    ):
        return error("retry_unavailable", 409)
    options = collection_options(request.identity, data)
    if options is None:
        return error("payment_unavailable", 409)
    if order.promotion:
        offer = price_coupon(order.promotion["code"], order.lines, order.currency, request.identity)
        if offer.get("promotion") != order.promotion or not reserve(order.promotion):
            return error("retry_unavailable", 409)
    attempt.retry_key = key
    attempt.retry_digest = digest
    attempt.save(update_fields=["retry_key", "retry_digest"])
    order.payment_method = method
    if method == "cash_on_delivery":
        order.payment_status = "cash_due"
        release(order)
    else:
        order.payment_status = "pending_payment"
        order.save(update_fields=["payment_method", "payment_status", "updated_at"])
        start_attempt(order, attempt.expires_at, attempt.apple_pay_route, options)
    return None
