"""Test-only hosted collection using an opaque session capability."""

import hmac
import json
from urllib.parse import urlencode, urlsplit
from uuid import UUID

from django.conf import settings
from django.db.models import F
from django.http import Http404, HttpResponse, HttpResponseRedirect, JsonResponse
from django.shortcuts import get_object_or_404
from django.utils.html import format_html
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods, require_POST

from apps.accounts.core import error
from apps.accounts.rollout import is_rollout_enabled

from .hosted import payment_transaction, recheck
from .models import Order
from .payment_models import PaymentAttempt
from .payments import available_payment_methods, provider_payment_methods
from .refunds import net_amount
from .saved import validate_saved


def _locked_session(attempt_id):
    session = get_object_or_404(PaymentAttempt, pk=attempt_id)
    order = Order.objects.select_for_update().get(pk=session.order_id)
    session.refresh_from_db()
    return order, session


def _web_redirect(request, attempt_id):
    if request.GET.get("legacy") == "1" or not is_rollout_enabled("payment_simulator"):
        return None
    origin = ""
    if request.headers.get("X-BloomBite-Proxy") != "web":
        # Flutter opens Django directly. Never trust an Origin or a return URL
        # from the caller with this capability. Keep the form on ambiguous hosts.
        if len(settings.CSRF_TRUSTED_ORIGINS) != 1:
            return None
        origin = settings.CSRF_TRUSTED_ORIGINS[0].rstrip("/")
        parts = urlsplit(origin)
        if (
            not parts.hostname
            or "*" in origin
            or parts.username is not None
            or parts.path
            or parts.query
            or parts.fragment
            or not (
                parts.scheme == "https"
                or (parts.scheme == "http" and parts.hostname in ("localhost", "127.0.0.1", "::1"))
            )
        ):
            return None
    options = {"lang": ("ar", "en"), "theme": ("dark", "light")}
    query = urlencode(
        {
            key: request.GET[key]
            for key, allowed in options.items()
            if request.GET.get(key) in allowed
        }
    )
    target = f"{origin}/payments/simulator/{attempt_id}"
    response = HttpResponseRedirect(f"{target}?{query}" if query else target)
    response["Referrer-Policy"] = "no-referrer"
    response["Vary"] = "X-BloomBite-Proxy"
    return response


def _snapshot(attempt):
    return JsonResponse(
        {
            "amount": format(attempt.amount, ".2f"),
            "currency": attempt.currency,
            "net": format(net_amount(attempt), ".2f"),
            "method": attempt.method,
            "masked_reference": attempt.masked_reference,
            "provider_status": attempt.provider_status,
        }
    )


def _json_action(request):
    # The attempt UUID is the only authority, independent of browser cookies.
    # Require a JSON-only request, never a cross-site form submission.
    if request.content_type != "application/json":
        return None
    try:
        body = json.loads(request.body)
    except (ValueError, RecursionError):
        return None
    return body["action"] if isinstance(body, dict) and set(body) == {"action"} else None


@csrf_exempt
@never_cache
@require_http_methods(["GET", "POST"])
@payment_transaction
def simulator(request, attempt_id, *, api=False):
    if api and not is_rollout_enabled("payment_simulator"):
        return error("payment_unavailable", 404)
    try:
        order, attempt = _locked_session(attempt_id)
    except Http404:
        return error("payment_unavailable", 404)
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
        if api:
            return _snapshot(attempt)
        redirect = _web_redirect(request, attempt_id)
        if redirect:
            return redirect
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
    action = _json_action(request) if api else request.POST.get("action")
    if action not in ("approve", "decline", "delay", "timeout"):
        return error("invalid_action")
    if attempt.provider_status not in ("paid", "failed"):
        attempt.provider_status = {"decline": "failed", "timeout": "timeout"}.get(action, "paid")
        attempt.masked_reference = "•••• 4242" if attempt.method == "electronic" else "Apple Pay"
        attempt.save(update_fields=["provider_status", "masked_reference"])
    if action != "delay" and attempt.status == "pending":
        recheck(order)
    if api:
        return _snapshot(attempt)
    return HttpResponse("Return to BloomBite to check your payment.")


@csrf_exempt
@never_cache
@require_POST
@payment_transaction
def callback(request):
    if "electronic" not in provider_payment_methods(settings.PAYMENT_CURRENCY, native=False):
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
