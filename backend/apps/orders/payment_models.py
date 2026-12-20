from uuid import uuid4

from django.db import models


class PaymentAttempt(models.Model):
    # The provider's idempotency key and hosted session identifier are the same
    # immutable UUID. Each retry gets a fresh one only after a confirmed decline.
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    order = models.ForeignKey(
        "orders.Order", on_delete=models.PROTECT, related_name="payment_attempts"
    )
    method = models.CharField(max_length=32)
    retry_key = models.CharField(max_length=128, blank=True)
    retry_digest = models.CharField(max_length=64, blank=True)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=8)
    status = models.CharField(max_length=12, default="pending")
    provider_status = models.CharField(max_length=12, default="pending")
    masked_reference = models.CharField(max_length=32, blank=True)
    save_method = models.BooleanField(default=False)
    saved_method_id = models.UUIDField(null=True)
    apple_pay_route = models.CharField(max_length=8, blank=True)
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = (
            models.UniqueConstraint(
                fields=["order"],
                condition=models.Q(status__in=["pending", "paid"]),
                name="one_payable_attempt_per_order",
            ),
        )

    def __str__(self):
        return f"{self.order_id} / {self.status}"


class PaymentEvent(models.Model):
    refund = models.ForeignKey("orders.Refund", null=True, on_delete=models.PROTECT)
    attempt = models.ForeignKey(PaymentAttempt, on_delete=models.PROTECT, related_name="events")
    kind = models.CharField(max_length=32)
    outcome = models.CharField(max_length=32)
    needs_review = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.kind} / {self.outcome}"
