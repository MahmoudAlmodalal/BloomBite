from uuid import uuid4

from django.conf import settings
from django.db import models


class Refund(models.Model):
    # The simulator accepts this immutable UUID as its idempotency key and reference.
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    attempt = models.ForeignKey(
        "orders.PaymentAttempt", on_delete=models.PROTECT, related_name="refunds"
    )
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True)
    claim = models.CharField(max_length=80, unique=True)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    reason = models.CharField(max_length=500)
    evidence = models.CharField(max_length=500)
    status = models.CharField(max_length=12)
    provider_status = models.CharField(max_length=12)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("created_at", "pk")
        constraints = (
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="positive_refund"),
        )

    def __str__(self):
        return f"Refund {self.id} / {self.status}"
