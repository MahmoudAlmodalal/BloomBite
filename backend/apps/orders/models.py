from uuid import uuid4

from django.conf import settings
from django.db import models

PAYMENT_METHODS = (
    ("cash_on_delivery", "Cash on delivery"),
    ("electronic", "Electronic"),
)

ORDER_STATUSES = (
    ("awaiting_payment", "Awaiting payment"),
    ("awaiting_acceptance", "Awaiting acceptance"),
    ("accepted", "Accepted"),
    ("preparing", "Preparing"),
    ("ready", "Ready"),
    ("out_for_delivery", "Out for delivery"),
    ("delivered", "Delivered"),
    ("rejected", "Rejected"),
    ("cancelled", "Cancelled"),
    ("expired", "Expired"),
)

DELIVERY_STATUSES = (
    ("pending", "Pending"),
    ("assigned", "Assigned"),
    ("picked_up", "Picked up"),
    ("delivered", "Delivered"),
    ("cancelled", "Cancelled"),
)

PAYMENT_STATUSES = (
    ("cash_due", "Cash due"),
    ("pending_payment", "Pending payment"),
    ("paid", "Paid"),
    ("refunded", "Refunded"),
)


def generate_reference():
    return f"BB-{uuid4().hex[:8].upper()}"


class Order(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    reference = models.CharField(max_length=24, unique=True, default=generate_reference)
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="orders"
    )
    restaurant = models.ForeignKey(
        "catalog.Restaurant", on_delete=models.PROTECT, related_name="orders"
    )
    submission_key = models.CharField(max_length=128)
    request_fingerprint = models.CharField(max_length=64)
    quote_digest = models.CharField(max_length=64, unique=True)

    payment_method = models.CharField(max_length=32, choices=PAYMENT_METHODS)
    order_status = models.CharField(max_length=32, choices=ORDER_STATUSES)
    delivery_status = models.CharField(max_length=32, choices=DELIVERY_STATUSES)
    payment_status = models.CharField(max_length=32, choices=PAYMENT_STATUSES)
    notes = models.CharField(max_length=500, blank=True, default="")

    restaurant_name = models.JSONField(default=dict)
    restaurant_slug = models.CharField(max_length=120)
    lines = models.JSONField(default=list)
    destination = models.JSONField(default=dict)
    fulfillment_mode = models.CharField(max_length=16)
    subtotal = models.DecimalField(max_digits=10, decimal_places=2)
    fee = models.DecimalField(max_digits=10, decimal_places=2)
    discount = models.DecimalField(max_digits=10, decimal_places=2)
    total = models.DecimalField(max_digits=10, decimal_places=2)
    minimum_subtotal = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=8)

    prep_time_minutes = models.PositiveSmallIntegerField(null=True, blank=True)
    decline_reason = models.CharField(max_length=500, blank=True, default="")
    cancellation_reason = models.CharField(max_length=500, blank=True, default="")
    cancellation_requested_at = models.DateTimeField(null=True, blank=True)
    cancellation_request_reason = models.CharField(max_length=500, blank=True, default="")
    acceptance_deadline_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = (
            models.UniqueConstraint(
                fields=["customer", "submission_key"], name="unique_order_submission"
            ),
        )

    def __str__(self):
        return f"Order({self.reference}, {self.order_status})"


class Trip(models.Model):
    class Status(models.TextChoices):
        UNASSIGNED = "unassigned", "Unassigned"
        ASSIGNED = "assigned", "Assigned"
        PICKED_UP = "picked_up", "Picked up"
        DELIVERED = "delivered", "Delivered"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    order = models.OneToOneField(Order, on_delete=models.PROTECT, related_name="trip")
    pickup_address = models.CharField(max_length=240, blank=True)
    status = models.CharField(max_length=16, choices=Status, default=Status.UNASSIGNED)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Trip({self.order_id}, {self.status})"

    @property
    def cash_due(self):
        if (
            self.order.payment_method != "cash_on_delivery"
            or self.order.payment_status != "cash_due"
        ):
            return None
        waiver = getattr(self, "cash_exception", None)
        return waiver.amount if waiver else self.order.total


class OrderEvent(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="events")
    event_type = models.CharField(max_length=48)
    from_status = models.CharField(max_length=32, blank=True, default="")
    to_status = models.CharField(max_length=32)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    actor_role = models.CharField(max_length=32)
    reason = models.CharField(max_length=500, blank=True, default="")
    metadata = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at", "id")

    def __str__(self):
        return f"OrderEvent({self.order_id}, {self.event_type}->{self.to_status})"


class TripOffer(models.Model):
    class Status(models.TextChoices):
        OFFERED = "offered"
        DECLINED = "declined"
        EXPIRED = "expired"
        WITHDRAWN = "withdrawn"
        ASSIGNED = "assigned"
        RELEASED = "released"
        COMPLETED = "completed"
        CANCELLED = "cancelled"

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    trip = models.ForeignKey(Trip, on_delete=models.PROTECT, related_name="offers")
    driver = models.ForeignKey("delivery.Driver", on_delete=models.PROTECT)
    grant_revision = models.PositiveBigIntegerField()
    offered_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    status = models.CharField(max_length=16, choices=Status, default=Status.OFFERED)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    pickup_failures = models.PositiveSmallIntegerField(default=0)
    pickup_retry_at = models.DateTimeField(null=True)
    delivery_failures = models.PositiveSmallIntegerField(default=0)
    delivery_retry_at = models.DateTimeField(null=True)
    accepted_at = models.DateTimeField(null=True)
    ended_at = models.DateTimeField(null=True)

    class Meta:
        constraints = (
            models.UniqueConstraint(
                fields=["trip"], condition=models.Q(status="assigned"), name="one_assignee_per_trip"
            ),
            models.UniqueConstraint(
                fields=["trip", "driver"],
                condition=models.Q(status="offered"),
                name="one_pending_offer_per_driver_trip",
            ),
        )

    def __str__(self):
        return f"TripOffer({self.trip_id}, {self.driver_id}, {self.status})"


class CashException(models.Model):
    """Operations may waive part or all of the balance on a picked-up trip."""

    trip = models.OneToOneField(Trip, on_delete=models.PROTECT, related_name="cash_exception")
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    authorized_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    reason = models.CharField(max_length=500)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"CashException({self.trip_id})"


class DeliveryProof(models.Model):
    trip = models.OneToOneField(Trip, on_delete=models.PROTECT, related_name="proof")
    offer = models.OneToOneField(TripOffer, on_delete=models.PROTECT)
    code_digest = models.CharField(max_length=64)
    cash_collected = models.DecimalField(max_digits=10, decimal_places=2, null=True)
    currency = models.CharField(max_length=8)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"DeliveryProof({self.trip_id})"
