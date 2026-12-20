"""Cash handover remittances and COD dispute records for driver shift reconciliation."""

from uuid import uuid4

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.catalog.fields.money import AmountField
from apps.catalog.validators.catalog import validate_currency

from .terms import ZERO


class CashDisputeStatus(models.TextChoices):
    OPEN = "open", "Open"
    RESOLVED = "resolved", "Resolved"


class CashDisputeResolution(models.TextChoices):
    UPHELD_OWED = "upheld_owed", "Upheld (still owed)"
    CLEARED = "cleared", "Cleared (verified)"


class CashHandover(models.Model):
    """Immutable record of one verified cash remittance against a COD delivered order."""

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    order = models.ForeignKey(
        "orders.Order", on_delete=models.PROTECT, related_name="cash_handovers"
    )
    driver = models.ForeignKey(
        "delivery.Driver", on_delete=models.PROTECT, related_name="cash_handovers"
    )
    currency = models.CharField(max_length=3, validators=[validate_currency])
    amount = AmountField(max_digits=12, decimal_places=2)
    reference = models.CharField(max_length=128, unique=True)
    received_at = models.DateTimeField()
    evidence = models.CharField(max_length=255)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="recorded_cash_handovers",
    )
    recorded_at = models.DateTimeField(default=timezone.now)
    notes = models.CharField(max_length=500, blank=True, default="")

    class Meta:
        ordering = ("received_at", "id")
        constraints = (
            models.CheckConstraint(
                condition=Q(amount__gt=ZERO),
                name="cash_handover_positive_amount",
            ),
            models.CheckConstraint(
                condition=Q(currency__regex=r"^[A-Z]{3}$"),
                name="cash_handover_currency_code",
            ),
            models.CheckConstraint(
                condition=~Q(reference=""),
                name="cash_handover_nonempty_reference",
            ),
            models.CheckConstraint(
                condition=~Q(evidence=""),
                name="cash_handover_nonempty_evidence",
            ),
        )
        indexes = (
            models.Index(fields=["order", "received_at"], name="handover_order_received_idx"),
        )

    def __str__(self):
        return f"CashHandover({self.reference}, {self.amount} {self.currency})"

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValueError("CashHandover is immutable.")
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("CashHandover is immutable.")


class CashDispute(models.Model):
    """Held COD cash discrepancy record; transitions once from open to resolved."""

    Status = CashDisputeStatus
    Resolution = CashDisputeResolution

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    order = models.ForeignKey(
        "orders.Order", on_delete=models.PROTECT, related_name="cash_disputes"
    )
    driver = models.ForeignKey(
        "delivery.Driver", on_delete=models.PROTECT, related_name="cash_disputes"
    )
    currency = models.CharField(max_length=3, validators=[validate_currency])
    amount = AmountField(max_digits=12, decimal_places=2)
    reference = models.CharField(max_length=128, unique=True)
    status = models.CharField(
        max_length=16, choices=CashDisputeStatus, default=CashDisputeStatus.OPEN
    )
    resolution = models.CharField(
        max_length=24, choices=CashDisputeResolution, blank=True, default=""
    )
    reason = models.CharField(max_length=500)
    evidence = models.CharField(max_length=255)
    opened_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="opened_cash_disputes",
    )
    opened_at = models.DateTimeField(default=timezone.now)
    resolution_reason = models.CharField(max_length=500, blank=True, default="")
    resolution_evidence = models.CharField(max_length=255, blank=True, default="")
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="resolved_cash_disputes",
    )
    resolved_at = models.DateTimeField(null=True, blank=True)
    revision = models.PositiveBigIntegerField(default=1)

    class Meta:
        ordering = ("opened_at", "id")
        constraints = (
            models.CheckConstraint(
                condition=Q(amount__gt=ZERO),
                name="cash_dispute_positive_amount",
            ),
            models.CheckConstraint(
                condition=Q(currency__regex=r"^[A-Z]{3}$"),
                name="cash_dispute_currency_code",
            ),
            models.CheckConstraint(
                condition=~Q(reference=""),
                name="cash_dispute_nonempty_reference",
            ),
            models.CheckConstraint(
                condition=~Q(reason=""),
                name="cash_dispute_nonempty_reason",
            ),
            models.CheckConstraint(
                condition=~Q(evidence=""),
                name="cash_dispute_nonempty_evidence",
            ),
            models.CheckConstraint(
                condition=(
                    Q(
                        status="open",
                        resolution="",
                        resolution_reason="",
                        resolution_evidence="",
                        resolved_by__isnull=True,
                        resolved_at__isnull=True,
                    )
                    | (
                        Q(
                            status="resolved",
                            resolution__in=("upheld_owed", "cleared"),
                            resolved_by__isnull=False,
                            resolved_at__isnull=False,
                        )
                        & ~Q(resolution_reason="")
                        & ~Q(resolution_evidence="")
                    )
                ),
                name="cash_dispute_resolution_rule",
            ),
        )
        indexes = (models.Index(fields=["order", "status"], name="cash_dispute_order_status_idx"),)

    def __str__(self):
        return f"CashDispute({self.reference}, {self.status}, {self.amount} {self.currency})"

    def save(self, *args, **kwargs):
        if not self._state.adding and getattr(self, "_loaded_status", None) == "resolved":
            raise ValueError("Resolved CashDispute is immutable.")
        result = super().save(*args, **kwargs)
        self._loaded_status = self.status
        return result

    def delete(self, *args, **kwargs):
        raise ValueError("CashDispute cannot be deleted.")

    @classmethod
    def from_db(cls, db, field_names, values):
        instance = super().from_db(db, field_names, values)
        instance._loaded_status = instance.status
        return instance
