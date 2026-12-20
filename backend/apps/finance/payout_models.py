"""Evidence of payments already made outside BloomBite."""

from django.conf import settings
from django.db import models

from apps.catalog.fields.money import AmountField


class Payout(models.Model):
    batch = models.OneToOneField(
        "finance.SettlementBatch", on_delete=models.PROTECT, related_name="payout"
    )
    reference = models.CharField(max_length=80, unique=True)
    amount = AmountField(max_digits=12, decimal_places=2)
    evidence = models.CharField(max_length=500)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    recorded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = (
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="payout_positive"),
            models.CheckConstraint(
                condition=~models.Q(reference="") & ~models.Q(evidence=""),
                name="payout_evidence_required",
            ),
        )

    def __str__(self):
        return self.reference


class PayoutCheck(models.Model):
    payout = models.ForeignKey(Payout, on_delete=models.PROTECT, related_name="checks")
    amount = AmountField(max_digits=12, decimal_places=2)
    evidence = models.CharField(max_length=500)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("pk",)
        constraints = (
            models.CheckConstraint(
                condition=models.Q(amount__gte=0) & ~models.Q(evidence=""),
                name="payout_check_evidence_required",
            ),
        )

    def __str__(self):
        return f"PayoutCheck({self.payout_id}, {self.amount})"
