"""Coupon usage accounting and atomic reservation availability.

Usage is derived from orders that carry a frozen promotion snapshot plus the
normal order lifecycle (acceptance event and status). A submitted order that
has not yet been accepted is a reservation; rejection, cancellation before
acceptance and expiry release it, while restaurant acceptance consumes it.
Later cancellation or refunds never restore usage.
"""

from decimal import Decimal

from django.db.models import Count, Exists, F, OuterRef, Q, Sum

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
    from apps.orders.models import Order, OrderEvent

    orders = Order.objects.filter(promotion__campaign_id=str(campaign.pk))
    if customer is not None:
        orders = orders.filter(customer=customer)
    accepted = OrderEvent.objects.filter(order_id=OuterRef("pk"), event_type="accepted")
    consumed = Q(order_status__in=CONSUMED_STATUSES) | Exists(accepted)
    reserved = ~consumed & ~Q(order_status__in=RELEASED_STATUSES)
    return orders.aggregate(
        reserved_count=Count("pk", filter=reserved),
        consumed_count=Count("pk", filter=consumed),
        reserved_amount=Sum("discount", filter=reserved, default=ZERO),
        consumed_amount=Sum("discount", filter=consumed, default=ZERO),
    )


def available(campaign, customer, discount, *, lock=False):
    if discount <= ZERO:
        return False
    if lock:
        # At REPEATABLE READ a row lock alone does not refresh an old snapshot.
        # A concurrent writer must retry placement against the winning order.
        from .models import Campaign

        if not Campaign.objects.filter(pk=campaign.pk).update(revision=F("revision")):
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
