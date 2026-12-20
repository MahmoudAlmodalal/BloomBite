"""Test-only hosted collection using an opaque session capability."""

import hmac
import json
from uuid import UUID

from django.conf import settings
from django.db.models import F
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404
from django.utils.html import format_html
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods, require_POST

from apps.accounts.core import error

from .hosted import payment_transaction, recheck
from .models import Order
from .payment_models import PaymentAttempt
from .payments import available_payment_methods
from .refunds import net_amount
from .saved import validate_saved


def _locked_session(attempt_id):
    session = get_object_or_404(PaymentAttempt, pk=attempt_id)
    order = Order.objects.select_for_update().get(pk=session.order_id)
    session.refresh_from_db()
    return order, session


@csrf_exempt
@never_cache
@require_http_methods(["GET", "POST"])
@payment_transaction
def simulator(request, attempt_id):
    order, attempt = _locked_session(attempt_id)
    methods = available_payment_methods(
        attempt.currency,
        native=attempt.apple_pay_route == "ios",
        apple_pay_route=attempt.apple_pay_route,
    )
    if attempt.method not in methods:
        return error("payment_unavailable", 404)
    if (
        attempt.saved_method_id
        and attempt.provider_status in ("pending", "failed")
        and not validate_saved(order.customer, attempt.saved_method_id)
    ):
        if request.method == "POST" and attempt.status == "pending":
            recheck(order)
        return error("payment_unavailable", 409)
    if request.method == "GET":
        return HttpResponse(
            format_html(
                '<!doctype html><meta name="viewport" content="width=device-width">'
                "<title>Payment simulator</title><h1>Payment simulator</h1>"
                '<p>{} {} · {} {}</p><p>Net: {} {}</p><form method="post">'
                '<button name="action" value="approve">Approve</button>'
                '<button name="action" value="decline">Decline</button>'
                '<button name="action" value="delay">Delay</button>'
                '<button name="action" value="timeout">Timeout</button></form>',
                attempt.amount,
                attempt.currency,
                attempt.method,
                attempt.masked_reference,
                net_amount(attempt),
                attempt.currency,
            )
        )
    action = request.POST.get("action")
    if action not in ("approve", "decline", "delay", "timeout"):
        return error("invalid_action")
    if attempt.provider_status not in ("paid", "failed"):
        attempt.provider_status = {"decline": "failed", "timeout": "timeout"}.get(action, "paid")
        attempt.masked_reference = "•••• 4242" if attempt.method == "electronic" else "Apple Pay"
        attempt.save(update_fields=["provider_status", "masked_reference"])
    if action != "delay" and attempt.status == "pending":
        recheck(order)
    return HttpResponse("Return to BloomBite to check your payment.")


@csrf_exempt
@never_cache
@require_POST
@payment_transaction
def callback(request):
    if "electronic" not in available_payment_methods(settings.PAYMENT_CURRENCY, native=False):
        return error("payment_unavailable", 404)
    expected = hmac.digest(settings.PAYMENT_CREDENTIALS.encode(), request.body, "sha256").hex()
    signature = request.headers.get("X-Payment-Signature", "")
    if not signature.isascii() or not hmac.compare_digest(expected, signature):
        return error("invalid_signature", 403)
    try:
        event = json.loads(request.body)
        attempt_id = UUID(str(event["attempt_id"]))
        status = event["status"]
        if status not in ("paid", "failed", "pending"):
            return error("invalid_event")
    except (ValueError, KeyError, TypeError, RecursionError):
        return error("invalid_event")

    order, attempt = _locked_session(attempt_id)
    if (
        event.get("amount") != format(attempt.amount, ".2f")
        or event.get("currency") != attempt.currency
        or (status != "pending" and status != attempt.provider_status)
    ):
        attempt.events.create(kind="callback", outcome="mismatch", needs_review=True)
        # Invalidate stale settlement snapshots without changing the customer receipt.
        Order.objects.filter(pk=order.pk).update(updated_at=F("updated_at"))
        return error("payment_mismatch", 409)
    attempt.events.create(kind="callback", outcome=status)
    # Never apply a previous session's callback to a replacement attempt.
    if attempt.status == "pending":
        recheck(order)
    return JsonResponse({"received": True})
