"""Immutable provider reconciliation reports, match records, and decision history."""

from uuid import uuid4

from django.conf import settings
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from apps.catalog.fields.money import AmountField
from apps.catalog.validators.catalog import validate_currency

from .ledger import ZERO


class ProviderRecordType(models.TextChoices):
    PAYMENT = "payment", "Payment"
    REFUND = "refund", "Refund"


class ProviderMatchStatus(models.TextChoices):
    MATCHED = "matched", "Matched"
    MISSING = "missing", "Missing"
    DUPLICATED = "duplicated", "Duplicated"
    MISMATCHED = "mismatched", "Mismatched"
    DISPUTED = "disputed", "Disputed"


class ProviderResolutionChoice(models.TextChoices):
    RELEASE = "release", "Release"
    DISMISS = "dismiss", "Dismiss"
    HOLD = "hold", "Hold"


class ProviderReport(models.Model):
    """Immutable snapshot of one provider settlement report import."""

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    report_key = models.CharField(max_length=128, unique=True)
    content_digest = models.CharField(max_length=64)
    provider_name = models.CharField(max_length=64, default="simulator")
    currency = models.CharField(max_length=3, validators=[validate_currency])
    period_start = models.DateTimeField()
    period_end = models.DateTimeField()
    row_count = models.PositiveIntegerField(default=0)
    imported_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="provider_reports",
    )
    imported_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ("-imported_at", "id")
        constraints = (
            models.CheckConstraint(
                condition=Q(currency__regex=r"^[A-Z]{3}$"),
                name="provider_report_currency_code",
            ),
            models.CheckConstraint(
                condition=~Q(report_key=""),
                name="provider_report_nonempty_key",
            ),
            models.CheckConstraint(
                condition=Q(period_end__gt=F("period_start")),
                name="provider_report_valid_window",
            ),
        )
        indexes = (
            models.Index(
                fields=["currency", "period_start", "period_end"],
                name="provider_rep_period_idx",
            ),
        )

    def __str__(self):
        return f"ProviderReport({self.report_key}, {self.currency})"

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValueError("ProviderReport is immutable.")
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("ProviderReport is immutable.")


class ProviderRecord(models.Model):
    """One reconciled provider line or missing expected payment/refund record."""

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    report = models.ForeignKey(
        ProviderReport,
        on_delete=models.PROTECT,
        related_name="records",
    )
    line_number = models.PositiveIntegerField()
    record_type = models.CharField(max_length=16, choices=ProviderRecordType)
    provider_reference = models.CharField(max_length=128)
    order = models.ForeignKey(
        "orders.Order",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="provider_records",
    )
    payment_attempt = models.ForeignKey(
        "orders.PaymentAttempt",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="provider_records",
    )
    refund = models.ForeignKey(
        "orders.Refund",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="provider_records",
    )
    currency = models.CharField(max_length=3, validators=[validate_currency])
    reported_currency = models.CharField(max_length=3, blank=True, default="")
    expected_currency = models.CharField(max_length=3, blank=True, default="")
    reported_amount = AmountField(max_digits=12, decimal_places=2, null=True, blank=True)
    expected_amount = AmountField(max_digits=12, decimal_places=2, null=True, blank=True)
    reported_status = models.CharField(max_length=24, blank=True, default="")
    expected_status = models.CharField(max_length=24, blank=True, default="")
    reported_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=16, choices=ProviderMatchStatus)
    detail_code = models.CharField(max_length=64, blank=True, default="")
    revision = models.PositiveBigIntegerField(default=1)
    resolution = models.CharField(
        max_length=16, choices=ProviderResolutionChoice, blank=True, default=""
    )
    resolution_evidence = models.CharField(max_length=255, blank=True, default="")
    resolution_reason = models.CharField(max_length=500, blank=True, default="")
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="resolved_provider_records",
    )
    resolved_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("report__imported_at", "line_number", "id")
        constraints = (
            models.CheckConstraint(
                condition=Q(currency__regex=r"^[A-Z]{3}$"),
                name="provider_record_currency_code",
            ),
            models.CheckConstraint(
                condition=~Q(provider_reference=""),
                name="provider_record_nonempty_ref",
            ),
            models.CheckConstraint(
                condition=(Q(reported_amount__isnull=True) | Q(reported_amount__gte=ZERO))
                & (Q(expected_amount__isnull=True) | Q(expected_amount__gte=ZERO)),
                name="provider_record_nonneg_amt",
            ),
            models.CheckConstraint(
                condition=Q(resolved_at__isnull=True)
                | (
                    Q(resolution__in=["release", "dismiss"])
                    & ~Q(resolution_evidence="")
                    & ~Q(resolution_reason="")
                    & Q(resolved_by__isnull=False)
                ),
                name="provider_record_resolved_ok",
            ),
            models.UniqueConstraint(
                fields=["report", "line_number"],
                name="unique_provider_report_line",
            ),
        )
        indexes = (
            models.Index(fields=["report", "status"], name="provider_rec_rep_status_idx"),
            models.Index(
                fields=["record_type", "provider_reference", "currency"],
                name="provider_rec_lookup_idx",
            ),
            models.Index(fields=["order", "status"], name="provider_rec_order_idx"),
        )

    def __str__(self):
        return f"ProviderRecord({self.provider_reference}, {self.record_type}, {self.status})"


class ProviderDecision(models.Model):
    """Append-only authorized resolution and hold history for a provider record."""

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    record = models.ForeignKey(
        ProviderRecord,
        on_delete=models.PROTECT,
        related_name="decisions",
    )
    decision = models.CharField(max_length=16, choices=ProviderResolutionChoice)
    previous_status = models.CharField(max_length=16)
    previous_resolution = models.CharField(max_length=16, blank=True, default="")
    evidence = models.CharField(max_length=255)
    reason = models.CharField(max_length=500)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="provider_decisions",
    )
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ("created_at", "id")
        constraints = (
            models.CheckConstraint(
                condition=~Q(evidence=""),
                name="provider_decision_evidence",
            ),
            models.CheckConstraint(
                condition=~Q(reason=""),
                name="provider_decision_reason",
            ),
        )

    def __str__(self):
        return f"ProviderDecision({self.record_id}, {self.decision})"

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValueError("ProviderDecision is immutable.")
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("ProviderDecision is immutable.")


__all__ = [
    "ProviderDecision",
    "ProviderMatchStatus",
    "ProviderRecord",
    "ProviderRecordType",
    "ProviderReport",
    "ProviderResolutionChoice",
]
