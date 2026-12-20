"""Coupon usage accounting and atomic reservation availability.

Usage is derived from orders that carry a frozen promotion snapshot plus the
normal order lifecycle (acceptance event and status). A submitted order that
has not yet been accepted is a reservation; rejection, cancellation before
acceptance and expiry release it, while restaurant acceptance consumes it.
Later cancellation or refunds never restore usage.
"""

from decimal import Decimal

from django.db.models import Count, Exists, F, OuterRef, Q, Sum
from django.utils import timezone

ZERO = Decimal("0.00")
CONSUMED_STATUSES = {
    "accepted",
    "preparing",
    "ready",
    "delivery_review",
    "out_for_delivery",
    "delivered",
    "failed",
}
RELEASED_STATUSES = {"rejected", "cancelled", "expired"}


def usage(campaign, *, customer=None):
    from apps.orders.models import Order, OrderEvent, PaymentAttempt

    orders = Order.objects.filter(promotion__campaign_id=str(campaign.pk))
    if customer is not None:
        orders = orders.filter(customer=customer)
    accepted = OrderEvent.objects.filter(order_id=OuterRef("pk"), event_type="accepted")
    consumed = Q(order_status__in=CONSUMED_STATUSES) | Exists(accepted)
    now = timezone.now()
    expired = PaymentAttempt.objects.filter(
        order_id=OuterRef("pk"), retry_key="", expires_at__lte=now
    )
    released = (
        Q(order_status__in=RELEASED_STATUSES)
        | Q(order_status="awaiting_acceptance", acceptance_deadline_at__lte=now)
        | (Q(order_status="awaiting_payment") & (Q(payment_status="failed") | Exists(expired)))
    )
    reserved = ~consumed & ~released
    return orders.aggregate(
        reserved_count=Count("pk", filter=reserved),
        consumed_count=Count("pk", filter=consumed),
        reserved_amount=Sum("discount", filter=reserved, default=ZERO),
        consumed_amount=Sum("discount", filter=consumed, default=ZERO),
    )


def reserve(promotion):
    """Serialize successful reservations in the same transaction as the order."""
    from .eligibility import live_campaigns
    from .models import Campaign

    # Under REPEATABLE READ a competing update forces a fresh placement snapshot.
    pk = promotion["campaign_id"]
    Campaign.objects.filter(pk=pk).update(revision=F("revision"))
    return live_campaigns().filter(pk=pk, active_version_id=promotion["version_id"]).exists()


def available(campaign, customer, discount):
    if discount <= ZERO:
        return False
    version = campaign.active_version
    totals = usage(campaign)
    used = totals["reserved_count"] + totals["consumed_count"]
    if version.max_uses is not None and used >= version.max_uses:
        return False
    if totals["reserved_amount"] + totals["consumed_amount"] + discount > version.budget:
        return False
    if version.per_account_limit is not None:
        own = usage(campaign, customer=customer)
        return own["reserved_count"] + own["consumed_count"] < version.per_account_limit
    return True
