"""Settlement batch, entry reservation, and immutable decision models (#99)."""

from uuid import uuid4

from django.conf import settings
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from apps.catalog.fields.money import AmountField
from apps.catalog.validators.catalog import validate_currency

from .ledger import ZERO


class BeneficiaryType(models.TextChoices):
    RESTAURANT = "restaurant", "Restaurant"
    DRIVER = "driver", "Driver"


class BatchStatus(models.TextChoices):
    PENDING_REVIEW = "pending_review", "Pending review"
    RETURNED = "returned", "Returned"
    APPROVED = "approved", "Approved"


class BatchDecisionAction(models.TextChoices):
    PREPARE = "prepare", "Prepare"
    RESUBMIT = "resubmit", "Resubmit"
    APPROVE = "approve", "Approve"
    RETURN = "return", "Return"


class SettlementBatch(models.Model):
    """Settlement batch grouping eligible ledger entries for one beneficiary and period."""

    Beneficiary = BeneficiaryType
    Status = BatchStatus

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    beneficiary_type = models.CharField(max_length=16, choices=BeneficiaryType)
    restaurant = models.ForeignKey(
        "catalog.Restaurant",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="settlement_batches",
    )
    driver = models.ForeignKey(
        "delivery.Driver",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="settlement_batches",
    )
    currency = models.CharField(max_length=3, validators=[validate_currency])
    period_start = models.DateTimeField()
    period_end = models.DateTimeField()
    status = models.CharField(
        max_length=16, choices=BatchStatus, default=BatchStatus.PENDING_REVIEW
    )
    submission = models.PositiveIntegerField(default=1)
    revision = models.PositiveBigIntegerField(default=1)
    total_amount = AmountField(max_digits=12, decimal_places=2, default=ZERO)
    carry_in_amount = AmountField(max_digits=12, decimal_places=2, default=ZERO)
    entry_count = models.PositiveIntegerField(default=0)
    prepared_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="prepared_settlement_batches",
    )
    prepared_at = models.DateTimeField(default=timezone.now)
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="submitted_settlement_batches",
    )
    submitted_at = models.DateTimeField(default=timezone.now)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="reviewed_settlement_batches",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    return_reason = models.CharField(max_length=500, blank=True, default="")
    notes = models.CharField(max_length=500, blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-prepared_at", "id")
        constraints = (
            models.CheckConstraint(
                condition=(
                    Q(beneficiary_type="restaurant", restaurant__isnull=False, driver__isnull=True)
                    | Q(beneficiary_type="driver", driver__isnull=False, restaurant__isnull=True)
                ),
                name="batch_beneficiary_xor",
            ),
            models.CheckConstraint(
                condition=Q(currency__regex=r"^[A-Z]{3}$"),
                name="batch_currency_code",
            ),
            models.CheckConstraint(
                condition=Q(period_end__gt=F("period_start")),
                name="batch_valid_window",
            ),
            models.CheckConstraint(
                condition=~Q(status="returned") | ~Q(return_reason=""),
                name="batch_return_reason_required",
            ),
            models.CheckConstraint(
                condition=Q(status="pending_review")
                | (Q(reviewed_by__isnull=False) & Q(reviewed_at__isnull=False)),
                name="batch_review_fields_rule",
            ),
            models.CheckConstraint(
                condition=~Q(status="approved")
                | (~Q(reviewed_by=F("prepared_by")) & ~Q(reviewed_by=F("submitted_by"))),
                name="batch_no_self_approval",
            ),
        )
        indexes = (
            models.Index(
                fields=["beneficiary_type", "currency", "period_start", "period_end"],
                name="batch_beneficiary_period_idx",
            ),
            models.Index(fields=["status", "prepared_at"], name="batch_status_idx"),
        )

    def __str__(self):
        return f"SettlementBatch({self.beneficiary_type}:{self.beneficiary_id}, {self.currency}, {self.status})"

    @property
    def beneficiary_id(self):
        return (
            str(self.restaurant_id)
            if self.beneficiary_type == "restaurant"
            else str(self.driver_id)
        )


class SettlementBatchItem(models.Model):
    """Reservation binding one ledger entry to one beneficiary type's batch submission."""

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    batch = models.ForeignKey(
        SettlementBatch,
        on_delete=models.PROTECT,
        related_name="items",
    )
    submission = models.PositiveIntegerField(default=1)
    ledger_entry = models.ForeignKey(
        "finance.LedgerEntry",
        on_delete=models.PROTECT,
        related_name="batch_items",
    )
    order = models.ForeignKey(
        "orders.Order",
        on_delete=models.PROTECT,
        related_name="batch_items",
    )
    beneficiary_type = models.CharField(max_length=16, choices=BeneficiaryType)
    amount = AmountField(max_digits=12, decimal_places=2)
    is_carry_in = models.BooleanField(default=False)
    entry_posted_at = models.DateTimeField()
    active = models.BooleanField(default=True)

    class Meta:
        ordering = ("entry_posted_at", "id")
        constraints = (
            models.UniqueConstraint(
                fields=["ledger_entry", "beneficiary_type"],
                condition=Q(active=True),
                name="unique_active_batch_entry_type",
            ),
            models.UniqueConstraint(
                fields=["batch", "submission", "ledger_entry"],
                name="unique_batch_sub_entry",
            ),
            models.CheckConstraint(
                condition=~Q(amount=ZERO),
                name="batch_item_nonzero_amount",
            ),
        )
        indexes = (
            models.Index(fields=["batch", "submission"], name="batch_item_batch_sub_idx"),
            models.Index(fields=["order"], name="batch_item_order_idx"),
        )

    def __str__(self):
        return (
            f"SettlementBatchItem({self.ledger_entry_id}, {self.beneficiary_type}, {self.amount})"
        )


class SettlementBatchDecision(models.Model):
    """Append-only history of preparation, return, resubmission, and approval actions."""

    Action = BatchDecisionAction

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    batch = models.ForeignKey(
        SettlementBatch,
        on_delete=models.PROTECT,
        related_name="decisions",
    )
    action = models.CharField(max_length=16, choices=BatchDecisionAction)
    submission = models.PositiveIntegerField(default=1)
    revision = models.PositiveBigIntegerField()
    previous_status = models.CharField(max_length=16, blank=True, default="")
    new_status = models.CharField(max_length=16, choices=BatchStatus)
    total_amount = AmountField(max_digits=12, decimal_places=2)
    carry_in_amount = AmountField(max_digits=12, decimal_places=2, default=ZERO)
    entry_count = models.PositiveIntegerField(default=0)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="settlement_batch_decisions",
    )
    reason = models.CharField(max_length=500, blank=True, default="")
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ("created_at", "id")
        constraints = (
            models.CheckConstraint(
                condition=~Q(action="return") | ~Q(reason=""),
                name="batch_decision_return_reason",
            ),
        )

    def __str__(self):
        return f"SettlementBatchDecision({self.batch_id}, {self.action}, rev={self.revision})"

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValueError("SettlementBatchDecision is immutable.")
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("SettlementBatchDecision is immutable.")


__all__ = [
    "BatchDecisionAction",
    "BatchStatus",
    "BeneficiaryType",
    "SettlementBatch",
    "SettlementBatchDecision",
    "SettlementBatchItem",
]
