"""Customer handoff and cash evidence, committed together under the order lock."""

import re
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.http import JsonResponse
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac

from apps.accounts import core
from apps.delivery.models import DriverLocation
from apps.finance.ledger import record_delivery

from .handoff import lock_assignment
from .models import DeliveryProof, Trip, TripOffer


def delivery_code(order_id, attempt):
    # Preserve codes issued before rollout, and invalidate them after intervention.
    key = str(order_id) if attempt == 1 else f"{order_id}:{attempt}"
    digest = salted_hmac("orders.delivery", key, algorithm="sha256").digest()
    return f"{int.from_bytes(digest) % 1_000_000:06d}"


def parse_cash(value):
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,8}(?:\.[0-9]{1,2})?", value):
        return Decimal(value)
    return None


@core.endpoint(access="driver")
@transaction.atomic
def complete_delivery(request):
    offer, denial = lock_assignment(request, delivery=True)
    if denial is not None:
        return denial

    trip = offer.trip
    order = trip.order
    code = request.data["code"]
    digest = salted_hmac("orders.proof", f"{offer.pk}:{code}", algorithm="sha256").hexdigest()
    cash = None
    if "cash_collected" in request.data:
        cash = parse_cash(request.data["cash_collected"])
        if cash is None:
            return core.error("invalid_cash")

    result = {"status": "delivered", "order_status": "delivered"}
    if offer.status == TripOffer.Status.COMPLETED:
        # A retry can acknowledge this exact handoff without restoring trip access.
        proof = trip.proof
        if (
            proof.offer_id != offer.pk
            or proof.cash_collected != cash
            or not constant_time_compare(proof.code_digest, digest)
        ):
            return core.error("delivery_conflict", 409)
        return JsonResponse(result)

    if (
        trip.status != Trip.Status.PICKED_UP
        or order.order_status != "out_for_delivery"
        or order.delivery_status != "picked_up"
    ):
        return core.error("delivery_unavailable", 409)
    due = trip.cash_due
    if due is None and not order.is_prepaid:
        return core.error("delivery_unavailable", 409)
    if cash != due:
        return core.error("cash_mismatch", 409)

    now = timezone.now()
    if offer.delivery_retry_at and now < offer.delivery_retry_at:
        return core.error("throttled", 429)
    if not constant_time_compare(code, delivery_code(order.pk, offer.delivery_attempt)):
        offer.delivery_failures += 1
        if offer.delivery_failures >= 5:
            offer.delivery_failures = 0
            offer.delivery_retry_at = now + timedelta(minutes=1)
        offer.save(update_fields=["delivery_failures", "delivery_retry_at"])
        return core.error("invalid_delivery_code")

    proof = DeliveryProof.objects.create(
        trip=trip, offer=offer, code_digest=digest, cash_collected=cash, currency=order.currency
    )
    offer.status = TripOffer.Status.COMPLETED
    DriverLocation.objects.filter(offer=offer).delete()
    offer.ended_at = now
    offer.save(update_fields=["status", "ended_at"])
    trip.status = Trip.Status.DELIVERED
    trip.save(update_fields=["status"])
    order.order_status = order.delivery_status = "delivered"
    if due is not None:
        order.payment_status = "paid"
    order.save(update_fields=["order_status", "delivery_status", "payment_status", "updated_at"])
    order.events.create(
        event_type="delivered",
        from_status="out_for_delivery",
        to_status=order.order_status,
        actor=request.identity,
        actor_role="driver",
    )
    record_delivery(order, proof=proof, driver=offer.driver, actor=request.identity, posted_at=now)
    return JsonResponse(result)
