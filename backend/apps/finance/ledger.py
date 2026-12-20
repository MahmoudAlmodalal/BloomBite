"""Shared immutable order ledger entries and mutable payout clearance state."""

from decimal import Decimal
from uuid import uuid4

from django.conf import settings
from django.core.exceptions import ObjectDoesNotExist
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from apps.catalog.fields.money import AmountField
from apps.catalog.validators.catalog import validate_currency

from .terms import ZERO, SettlementIneligibleError, assert_settlement_eligible

_UNSET = object()


class LedgerEntryKind(models.TextChoices):
    SALE = "sale", "Sale"
    REFUND = "refund", "Refund"
    ADJUSTMENT = "adjustment", "Adjustment"


def _money_str(value):
    return format(value, ".2f") if value is not None else None


def order_links(order_id, reference):
    return {
        "order_timeline": f"/api/v1/staff/console/finance-history?order={order_id}#order",
        "payment_timeline": f"/api/v1/staff/console/finance-history?order={order_id}#payments",
        "ledger_order": f"/api/v1/staff/console/ledger?reference={reference}",
    }


class LedgerEntry(models.Model):
    """Balanced, immutable accounting row for one order business event."""

    Kind = LedgerEntryKind

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    order = models.ForeignKey(
        "orders.Order", on_delete=models.PROTECT, related_name="ledger_entries"
    )
    driver = models.ForeignKey(
        "delivery.Driver",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="ledger_entries",
    )
    currency = models.CharField(max_length=3, validators=[validate_currency])
    kind = models.CharField(max_length=16, choices=LedgerEntryKind)
    reference = models.CharField(max_length=128, unique=True)
    original = models.ForeignKey(
        "self",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="adjustments",
    )

    # Signed balances: cash + processor == restaurant + platform + driver_amount.
    # `commission` is a memo breakdown included inside `platform`.
    cash = AmountField(max_digits=12, decimal_places=2, default=ZERO)
    processor = AmountField(max_digits=12, decimal_places=2, default=ZERO)
    restaurant = AmountField(max_digits=12, decimal_places=2, default=ZERO)
    platform = AmountField(max_digits=12, decimal_places=2, default=ZERO)
    driver_amount = AmountField(max_digits=12, decimal_places=2, default=ZERO)
    commission = AmountField(max_digits=12, decimal_places=2, default=ZERO)

    posted_at = models.DateTimeField(default=timezone.now)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="ledger_entries",
    )
    reason = models.CharField(max_length=500, blank=True, default="")
    evidence = models.CharField(max_length=255, blank=True, default="")

    class Meta:
        ordering = ("posted_at", "id")
        constraints = (
            models.CheckConstraint(
                condition=Q(
                    cash=F("restaurant") + F("platform") + F("driver_amount") - F("processor")
                ),
                name="ledger_entry_balanced",
            ),
            models.CheckConstraint(
                condition=Q(currency__regex=r"^[A-Z]{3}$"),
                name="ledger_entry_currency_code",
            ),
            models.CheckConstraint(
                condition=~Q(reference=""),
                name="ledger_entry_nonempty_reference",
            ),
            models.CheckConstraint(
                condition=(
                    Q(kind="sale", original__isnull=True)
                    | Q(kind="refund", original__isnull=False)
                    | Q(kind="adjustment")
                ),
                name="ledger_entry_original_rule",
            ),
            models.UniqueConstraint(
                fields=["order"],
                condition=Q(kind="sale"),
                name="unique_sale_ledger_entry_per_order",
            ),
        )
        indexes = (models.Index(fields=["order", "posted_at"], name="ledger_order_posted_idx"),)

    def __str__(self):
        return f"LedgerEntry({self.reference}, {self.kind}, {self.currency})"

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ValueError("LedgerEntry is immutable.")
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("LedgerEntry is immutable.")


class OrderClearance(models.Model):
    """Mutable verification and dispute state per order; defaults to held."""

    order = models.OneToOneField(
        "orders.Order",
        primary_key=True,
        on_delete=models.PROTECT,
        related_name="clearance",
    )
    cash_verified = models.BooleanField(default=False)
    provider_verified = models.BooleanField(default=False)
    disputed = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return (
            f"OrderClearance({self.order_id}, cash={self.cash_verified}, "
            f"provider={self.provider_verified}, disputed={self.disputed})"
        )


def _get_clearance(order):
    try:
        return order.clearance
    except ObjectDoesNotExist:
        return None


def payout_eligibility(order, *, clearance=_UNSET, sale_entry=_UNSET):
    """Return (eligible, hold_reason) for paying out an order's earnings."""
    if order.order_status != "delivered":
        return False, "not_delivered"
    try:
        assert_settlement_eligible(order)
    except SettlementIneligibleError as exc:
        return False, exc.reason
    if sale_entry is _UNSET:
        sale_entry = LedgerEntry.objects.filter(order=order, kind=LedgerEntryKind.SALE).first()
    if sale_entry is None:
        return False, "ledger_unposted"
    if clearance is _UNSET:
        clearance = OrderClearance.objects.filter(order=order).first()
    if clearance is None:
        return False, "clearance_missing"
    if clearance.disputed:
        return False, "disputed"
    from .adjustments import unresolved_refund

    if unresolved_refund(order):
        return False, "unresolved_refund"
    if order.is_prepaid and order.payment_attempts.filter(events__needs_review=True).exists():
        return False, "payment_review"
    if order.payment_method == "cash_on_delivery":
        if not clearance.cash_verified:
            return False, "cash_unverified"
    elif not clearance.provider_verified:
        return False, "provider_unverified"
    return True, ""


def is_payout_eligible(order):
    eligible, _ = payout_eligibility(order)
    return eligible


def record_delivery(order, *, proof, driver, actor, posted_at=None):
    """Record held clearance and balanced sale entry on delivery without blocking missing terms."""
    OrderClearance.objects.get_or_create(order=order)
    try:
        snapshot = assert_settlement_eligible(order)
    except SettlementIneligibleError:
        return None

    if snapshot.currency != order.currency or proof.currency != order.currency:
        return None

    if order.payment_method == "cash_on_delivery":
        if proof.cash_collected is None or proof.cash_collected != snapshot.total:
            return None
        cash = proof.cash_collected
        processor = ZERO
    else:
        if proof.cash_collected is not None:
            return None
        cash = ZERO
        processor = snapshot.total

    restaurant = snapshot.restaurant_net_amount
    platform = snapshot.platform_net_amount
    driver_amount = snapshot.fee_driver_amount
    commission = snapshot.platform_commission
    if None in (restaurant, platform, driver_amount, commission):
        return None
    if cash + processor != restaurant + platform + driver_amount:
        return None

    entry, _ = LedgerEntry.objects.get_or_create(
        reference=f"order:{order.pk}:sale",
        defaults={
            "order": order,
            "driver": driver,
            "currency": snapshot.currency,
            "kind": LedgerEntryKind.SALE,
            "original": None,
            "cash": Decimal(cash),
            "processor": Decimal(processor),
            "restaurant": Decimal(restaurant),
            "platform": Decimal(platform),
            "driver_amount": Decimal(driver_amount),
            "commission": Decimal(commission),
            "posted_at": posted_at or timezone.now(),
            "actor": actor,
            "reason": "order_delivered",
            "evidence": f"delivery_proof:{proof.pk}",
        },
    )
    # Refunds confirmed before delivery had no sale to reverse at the time.
    if processor:
        from apps.orders.refund_models import Refund

        from .adjustments import record_electronic_refund

        confirmed = Refund.objects.filter(
            attempt__order=order, attempt__status="paid", status="completed"
        ).select_related("actor", "attempt")
        for refund in confirmed.order_by("updated_at", "pk"):
            record_electronic_refund(order, refund)
    return entry


def _clearance_dict(clearance):
    if clearance is None:
        return {"cash_verified": False, "provider_verified": False, "disputed": False}
    return {
        "cash_verified": clearance.cash_verified,
        "provider_verified": clearance.provider_verified,
        "disputed": clearance.disputed,
    }


def serialize_entry(entry, *, clearance=_UNSET, sale_entry=_UNSET):
    order = entry.order
    if clearance is _UNSET:
        clearance = OrderClearance.objects.filter(order=order).first()
    if sale_entry is _UNSET and entry.kind == LedgerEntryKind.SALE:
        sale_entry = entry
    eligible, hold_reason = payout_eligibility(order, clearance=clearance, sale_entry=sale_entry)
    return {
        "id": str(entry.id),
        "order_id": str(entry.order_id),
        "order_reference": order.reference,
        "restaurant_id": str(order.restaurant_id),
        "driver_id": entry.driver_id,
        "currency": entry.currency,
        "kind": entry.kind,
        "reference": entry.reference,
        "original_id": str(entry.original_id) if entry.original_id else None,
        "cash": _money_str(entry.cash),
        "processor": _money_str(entry.processor),
        "restaurant": _money_str(entry.restaurant),
        "platform": _money_str(entry.platform),
        "driver_amount": _money_str(entry.driver_amount),
        "commission": _money_str(entry.commission),
        "posted_at": entry.posted_at.isoformat(),
        "actor_id": entry.actor_id,
        "reason": entry.reason,
        "evidence": entry.evidence,
        "clearance": _clearance_dict(clearance),
        "payout_eligible": eligible,
        "hold_reason": hold_reason,
        "links": order_links(order.pk, order.reference),
    }


def serialize_held_order(order):
    clearance = _get_clearance(order)
    try:
        proof = order.trip.proof
    except ObjectDoesNotExist:
        proof = None
    cash_collected = proof.cash_collected if proof is not None else None
    processor_funds = order.total if order.payment_method != "cash_on_delivery" else ZERO
    eligible, hold_reason = payout_eligibility(order, clearance=clearance, sale_entry=None)
    return {
        "order_id": str(order.pk),
        "order_reference": order.reference,
        "restaurant_id": str(order.restaurant_id),
        "payment_method": order.payment_method,
        "payment_status": order.payment_status,
        "currency": order.currency,
        "total": _money_str(order.total),
        "cash_collected": _money_str(cash_collected),
        "processor_funds": _money_str(processor_funds),
        "clearance": _clearance_dict(clearance),
        "payout_eligible": eligible,
        "hold_reason": hold_reason,
        "links": order_links(order.pk, order.reference),
    }
