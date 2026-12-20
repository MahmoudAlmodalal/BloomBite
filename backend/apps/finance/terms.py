"""Commercial settlement terms, approval policy invariants, and checkout snapshots."""

from decimal import ROUND_DOWN, ROUND_HALF_DOWN, ROUND_HALF_EVEN, ROUND_HALF_UP, Decimal
from uuid import uuid4

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import F, Q

from apps.catalog.fields.money import AmountField
from apps.catalog.validators.catalog import validate_currency

TWO_PLACES = Decimal("0.01")
FOUR_PLACES = Decimal("0.0001")
ZERO = Decimal("0.00")
HUNDRED = Decimal(100)

ROUNDING_MODES = {
    "HALF_EVEN": ROUND_HALF_EVEN,
    "HALF_UP": ROUND_HALF_UP,
    "DOWN": ROUND_DOWN,
    "HALF_DOWN": ROUND_HALF_DOWN,
}


class CommissionBasis(models.TextChoices):
    MERCHANDISE_SUBTOTAL = "merchandise_subtotal", "Merchandise subtotal"
    NET_MERCHANDISE = "net_merchandise", "Merchandise net of restaurant discount"
    SUBTOTAL_PLUS_FEE = "subtotal_plus_fee", "Merchandise subtotal plus delivery fee"


class DeliveryResponsibility(models.TextChoices):
    PLATFORM = "platform", "Platform"
    MERCHANT = "merchant", "Merchant"
    FULFILLMENT_MODE = "fulfillment_mode", "Order fulfillment mode"


class FeeAllocation(models.TextChoices):
    PLATFORM = "platform", "Platform"
    RESTAURANT = "restaurant", "Restaurant"
    DRIVER = "driver", "Driver"
    DELIVERY_OWNER = "delivery_owner", "Delivery owner"


class DiscountFunding(models.TextChoices):
    RESTAURANT = "restaurant", "Restaurant"
    PLATFORM = "platform", "Platform"
    SHARED = "shared", "Shared"


class RoundingPolicy(models.TextChoices):
    HALF_EVEN = "HALF_EVEN", "Round half to even"
    HALF_UP = "HALF_UP", "Round half up"
    DOWN = "DOWN", "Round down (toward zero)"
    HALF_DOWN = "HALF_DOWN", "Round half down"


class TermsStatus(models.TextChoices):
    DRAFT = "draft", "Draft"
    APPROVED = "approved", "Approved"


class SettlementIneligibleError(Exception):
    """Raised when live settlement is attempted without approved, frozen terms."""

    def __init__(self, reason):
        self.reason = reason
        super().__init__(reason)


def _money_str(value):
    return format(value, ".2f") if value is not None else None


def _rate_str(value):
    return format(value, ".4f") if value is not None else None


def _iso(value):
    return value.isoformat() if value is not None else None


def round_money(value: Decimal, rounding_policy: str) -> Decimal:
    return value.quantize(TWO_PLACES, rounding=ROUNDING_MODES[rounding_policy])


class FinanceTerms(models.Model):
    """Dated restaurant commercial agreement. Approved rows are strictly immutable."""

    Status = TermsStatus

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    restaurant = models.ForeignKey(
        "catalog.Restaurant", on_delete=models.PROTECT, related_name="finance_terms"
    )
    status = models.CharField(max_length=16, choices=TermsStatus, default=TermsStatus.DRAFT)
    revision = models.PositiveBigIntegerField(default=1)

    currency = models.CharField(max_length=3, validators=[validate_currency])
    commission_basis = models.CharField(max_length=32, choices=CommissionBasis)
    commission_rate_percent = AmountField(
        max_digits=7,
        decimal_places=4,
        validators=[MinValueValidator(ZERO), MaxValueValidator(HUNDRED)],
    )
    delivery_responsibility = models.CharField(max_length=24, choices=DeliveryResponsibility)
    fee_allocation = models.CharField(max_length=24, choices=FeeAllocation)
    discount_funding = models.CharField(max_length=16, choices=DiscountFunding)
    discount_platform_share_percent = AmountField(
        max_digits=7,
        decimal_places=4,
        default=Decimal("0.0000"),
        validators=[MinValueValidator(ZERO), MaxValueValidator(HUNDRED)],
    )
    rounding_policy = models.CharField(
        max_length=16, choices=RoundingPolicy, default=RoundingPolicy.HALF_EVEN
    )

    effective_immediately = models.BooleanField(default=False)
    effective_from = models.DateTimeField(null=True, blank=True)
    effective_to = models.DateTimeField(null=True, blank=True)

    payout_evidence_ref = models.CharField(max_length=255, blank=True, default="")
    payout_evidence_note = models.CharField(max_length=500, blank=True, default="")
    payout_evidence_signed_off_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="signed_off_finance_terms",
    )
    payout_evidence_signed_off_at = models.DateTimeField(null=True, blank=True)

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="created_finance_terms",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    last_reason = models.CharField(max_length=500, blank=True, default="")

    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="approved_finance_terms",
    )
    approved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-effective_from", "-created_at", "id")
        constraints = (
            models.CheckConstraint(
                condition=Q(currency__regex=r"^[A-Z]{3}$"),
                name="finance_terms_currency_code",
            ),
            models.CheckConstraint(
                condition=Q(commission_rate_percent__gte=0, commission_rate_percent__lte=100),
                name="finance_terms_rate_range",
            ),
            models.CheckConstraint(
                condition=Q(
                    discount_funding="restaurant",
                    discount_platform_share_percent=0,
                )
                | Q(
                    discount_funding="platform",
                    discount_platform_share_percent=100,
                )
                | Q(
                    discount_funding="shared",
                    discount_platform_share_percent__gt=0,
                    discount_platform_share_percent__lt=100,
                ),
                name="finance_terms_discount_share_match",
            ),
            models.CheckConstraint(
                condition=Q(effective_immediately=True) | Q(effective_from__isnull=False),
                name="finance_terms_start_or_immediate",
            ),
            models.CheckConstraint(
                condition=Q(effective_from__isnull=True)
                | Q(effective_to__isnull=True)
                | Q(effective_to__gt=F("effective_from")),
                name="finance_terms_valid_window",
            ),
            models.CheckConstraint(
                condition=~Q(status="approved")
                | (
                    Q(effective_from__isnull=False)
                    & ~Q(payout_evidence_ref="")
                    & Q(payout_evidence_signed_off_by__isnull=False)
                    & Q(payout_evidence_signed_off_at__isnull=False)
                    & Q(approved_by__isnull=False)
                    & Q(approved_at__isnull=False)
                ),
                name="finance_terms_approved_complete",
            ),
            models.UniqueConstraint(
                fields=["restaurant", "currency", "effective_from"],
                condition=Q(status="approved"),
                name="unique_approved_terms_start",
            ),
        )
        indexes = (
            models.Index(
                fields=["restaurant", "currency", "status", "effective_from"],
                name="finance_terms_lookup_idx",
            ),
        )

    def __str__(self):
        return f"FinanceTerms({self.restaurant_id}, {self.currency}, {self.status})"


class OrderTermsSnapshot(models.Model):
    """Immutable commercial terms snapshot frozen at order checkout."""

    order = models.OneToOneField(
        "orders.Order", on_delete=models.PROTECT, related_name="terms_snapshot"
    )
    terms = models.ForeignKey(
        FinanceTerms,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="order_snapshots",
    )
    settlement_eligible = models.BooleanField(default=False)
    ineligible_reason = models.CharField(max_length=64, blank=True, default="")

    currency = models.CharField(max_length=3, validators=[validate_currency])
    commission_basis = models.CharField(
        max_length=32, choices=CommissionBasis, blank=True, default=""
    )
    commission_rate_percent = AmountField(max_digits=7, decimal_places=4, null=True, blank=True)
    delivery_responsibility = models.CharField(
        max_length=24, choices=DeliveryResponsibility, blank=True, default=""
    )
    effective_delivery_owner = models.CharField(max_length=16, blank=True, default="")
    fee_allocation = models.CharField(max_length=24, choices=FeeAllocation, blank=True, default="")
    discount_funding = models.CharField(
        max_length=16, choices=DiscountFunding, blank=True, default=""
    )
    discount_platform_share_percent = AmountField(
        max_digits=7, decimal_places=4, null=True, blank=True
    )
    rounding_policy = models.CharField(
        max_length=16, choices=RoundingPolicy, blank=True, default=""
    )

    terms_effective_from = models.DateTimeField(null=True, blank=True)
    terms_effective_to = models.DateTimeField(null=True, blank=True)
    terms_approved_at = models.DateTimeField(null=True, blank=True)
    payout_evidence_ref = models.CharField(max_length=255, blank=True, default="")
    payout_evidence_signed_off_at = models.DateTimeField(null=True, blank=True)

    subtotal = AmountField(max_digits=12, decimal_places=2)
    fee = AmountField(max_digits=12, decimal_places=2)
    discount = AmountField(max_digits=12, decimal_places=2)
    total = AmountField(max_digits=12, decimal_places=2)

    commission_basis_amount = AmountField(max_digits=12, decimal_places=2, null=True, blank=True)
    platform_commission = AmountField(max_digits=12, decimal_places=2, null=True, blank=True)
    restaurant_merchandise_net = AmountField(max_digits=12, decimal_places=2, null=True, blank=True)
    fee_platform_amount = AmountField(max_digits=12, decimal_places=2, null=True, blank=True)
    fee_restaurant_amount = AmountField(max_digits=12, decimal_places=2, null=True, blank=True)
    fee_driver_amount = AmountField(max_digits=12, decimal_places=2, null=True, blank=True)
    discount_platform_amount = AmountField(max_digits=12, decimal_places=2, null=True, blank=True)
    discount_restaurant_amount = AmountField(max_digits=12, decimal_places=2, null=True, blank=True)
    restaurant_net_amount = AmountField(max_digits=12, decimal_places=2, null=True, blank=True)
    platform_net_amount = AmountField(max_digits=12, decimal_places=2, null=True, blank=True)

    captured_at = models.DateTimeField()

    class Meta:
        constraints = (
            models.CheckConstraint(
                condition=Q(currency__regex=r"^[A-Z]{3}$"),
                name="order_terms_currency_code",
            ),
            models.CheckConstraint(
                condition=(
                    Q(settlement_eligible=True, terms__isnull=False, ineligible_reason="")
                    | (Q(settlement_eligible=False, terms__isnull=True) & ~Q(ineligible_reason=""))
                ),
                name="order_terms_eligibility_consistency",
            ),
        )

    def __str__(self):
        return f"OrderTermsSnapshot({self.order_id}, eligible={self.settlement_eligible})"


def calculate_terms_amounts(terms, *, subtotal, fee, discount, fulfillment_mode, promotion=None):
    """Return exact Decimal breakdown conserving restaurant_net + platform_net + fee_driver == total."""
    subtotal = Decimal(subtotal).quantize(TWO_PLACES)
    fee = Decimal(fee).quantize(TWO_PLACES)
    discount = Decimal(discount).quantize(TWO_PLACES)
    rounding = terms.rounding_policy

    allocs = promotion.get("allocations") if isinstance(promotion, dict) else None
    if allocs:
        discount_platform = sum((Decimal(str(a["platform"])) for a in allocs), ZERO).quantize(
            TWO_PLACES
        )
        discount_restaurant = sum((Decimal(str(a["restaurant"])) for a in allocs), ZERO).quantize(
            TWO_PLACES
        )
    elif terms.discount_funding == DiscountFunding.RESTAURANT:
        discount_platform = ZERO
        discount_restaurant = discount
    elif terms.discount_funding == DiscountFunding.PLATFORM:
        discount_platform = discount
        discount_restaurant = ZERO
    else:
        discount_platform = round_money(
            discount * terms.discount_platform_share_percent / HUNDRED, rounding
        )
        discount_restaurant = discount - discount_platform

    if terms.commission_basis == CommissionBasis.MERCHANDISE_SUBTOTAL:
        basis_amount = subtotal
    elif terms.commission_basis == CommissionBasis.NET_MERCHANDISE:
        basis_amount = max(ZERO, subtotal - discount_restaurant)
    else:
        basis_amount = subtotal + fee

    platform_commission = round_money(
        basis_amount * terms.commission_rate_percent / HUNDRED, rounding
    )
    restaurant_merchandise_net = subtotal - discount_restaurant - platform_commission

    effective_delivery_owner = (
        fulfillment_mode
        if terms.delivery_responsibility == DeliveryResponsibility.FULFILLMENT_MODE
        else terms.delivery_responsibility
    )
    fee_target = (
        effective_delivery_owner
        if terms.fee_allocation == FeeAllocation.DELIVERY_OWNER
        else terms.fee_allocation
    )
    fee_platform = fee if fee_target == "platform" else ZERO
    fee_restaurant = fee if fee_target in ("restaurant", "merchant") else ZERO
    fee_driver = fee if fee_target == "driver" else ZERO

    restaurant_net = restaurant_merchandise_net + fee_restaurant
    platform_net = platform_commission + fee_platform - discount_platform

    return {
        "effective_delivery_owner": effective_delivery_owner,
        "commission_basis_amount": basis_amount,
        "platform_commission": platform_commission,
        "restaurant_merchandise_net": restaurant_merchandise_net,
        "fee_platform_amount": fee_platform,
        "fee_restaurant_amount": fee_restaurant,
        "fee_driver_amount": fee_driver,
        "discount_platform_amount": discount_platform,
        "discount_restaurant_amount": discount_restaurant,
        "restaurant_net_amount": restaurant_net,
        "platform_net_amount": platform_net,
    }


def applicable_terms(restaurant_id, currency, *, at):
    """Find the approved agreement covering UTC instant `at` under [effective_from, effective_to)."""
    return (
        FinanceTerms.objects.filter(
            restaurant_id=restaurant_id,
            currency=currency,
            status=TermsStatus.APPROVED,
            effective_from__lte=at,
            payout_evidence_signed_off_at__isnull=False,
        )
        .filter(Q(effective_to__isnull=True) | Q(effective_to__gt=at))
        .order_by("-effective_from", "-approved_at", "id")
        .first()
    )


def snapshot_order_terms(order, *, at):
    """Freeze the applicable agreement onto the order in the caller's transaction."""
    terms = applicable_terms(order.restaurant_id, order.currency, at=at)
    base = {
        "order": order,
        "currency": order.currency,
        "subtotal": order.subtotal,
        "fee": order.fee,
        "discount": order.discount,
        "total": order.total,
        "captured_at": at,
    }
    if terms is None:
        return OrderTermsSnapshot.objects.create(
            **base,
            terms=None,
            settlement_eligible=False,
            ineligible_reason="no_approved_terms",
        )
    promotion = getattr(order, "promotion", None) or {}
    if promotion:
        allocations = promotion["allocations"]
        if (
            len(allocations) != len(order.lines)
            or sum(Decimal(row["discount"]) for row in allocations) != order.discount
            or any(
                Decimal(row["platform"]) + Decimal(row["restaurant"]) != Decimal(row["discount"])
                for row in allocations
            )
        ):
            raise ValueError("Unbalanced promotion funding")
    amounts = calculate_terms_amounts(
        terms,
        subtotal=order.subtotal,
        fee=order.fee,
        discount=order.discount,
        fulfillment_mode=order.fulfillment_mode,
        promotion=promotion,
    )
    if promotion.get("allocations"):
        platform_share = Decimal(promotion["platform_percent"]).quantize(FOUR_PLACES)
        if platform_share == HUNDRED:
            discount_funding = DiscountFunding.PLATFORM
        elif platform_share == ZERO:
            discount_funding = DiscountFunding.RESTAURANT
        else:
            discount_funding = DiscountFunding.SHARED
    else:
        discount_funding = terms.discount_funding
        platform_share = terms.discount_platform_share_percent
    return OrderTermsSnapshot.objects.create(
        **base,
        terms=terms,
        settlement_eligible=True,
        ineligible_reason="",
        commission_basis=terms.commission_basis,
        commission_rate_percent=terms.commission_rate_percent,
        delivery_responsibility=terms.delivery_responsibility,
        fee_allocation=terms.fee_allocation,
        discount_funding=discount_funding,
        discount_platform_share_percent=platform_share,
        rounding_policy=terms.rounding_policy,
        terms_effective_from=terms.effective_from,
        terms_effective_to=terms.effective_to,
        terms_approved_at=terms.approved_at,
        payout_evidence_ref=terms.payout_evidence_ref,
        payout_evidence_signed_off_at=terms.payout_evidence_signed_off_at,
        **amounts,
    )


def assert_settlement_eligible(order):
    """Guard live settlement: fail unless the order has frozen, approved, evidenced terms."""
    snapshot = getattr(order, "terms_snapshot", None)
    if snapshot is None:
        snapshot = OrderTermsSnapshot.objects.select_related("terms").filter(order=order).first()
    if snapshot is None:
        raise SettlementIneligibleError("missing_snapshot")
    if not snapshot.settlement_eligible or snapshot.terms_id is None:
        raise SettlementIneligibleError(snapshot.ineligible_reason or "no_approved_terms")
    if not snapshot.payout_evidence_signed_off_at or not snapshot.payout_evidence_ref:
        raise SettlementIneligibleError("payout_evidence_missing")
    return snapshot


def serialize_terms(terms):
    return {
        "id": str(terms.id),
        "restaurant_id": str(terms.restaurant_id),
        "restaurant_slug": terms.restaurant.slug,
        "status": terms.status,
        "revision": terms.revision,
        "currency": terms.currency,
        "commission_basis": terms.commission_basis,
        "commission_rate_percent": _rate_str(terms.commission_rate_percent),
        "delivery_responsibility": terms.delivery_responsibility,
        "fee_allocation": terms.fee_allocation,
        "discount_funding": terms.discount_funding,
        "discount_platform_share_percent": _rate_str(terms.discount_platform_share_percent),
        "rounding_policy": terms.rounding_policy,
        "effective_immediately": terms.effective_immediately,
        "effective_from": _iso(terms.effective_from),
        "effective_to": _iso(terms.effective_to),
        "payout_evidence_ref": terms.payout_evidence_ref,
        "payout_evidence_note": terms.payout_evidence_note,
        "payout_evidence_signed_off_by_id": terms.payout_evidence_signed_off_by_id,
        "payout_evidence_signed_off_at": _iso(terms.payout_evidence_signed_off_at),
        "created_by_id": terms.created_by_id,
        "created_at": _iso(terms.created_at),
        "updated_at": _iso(terms.updated_at),
        "last_reason": terms.last_reason,
        "approved_by_id": terms.approved_by_id,
        "approved_at": _iso(terms.approved_at),
    }


def serialize_snapshot(snapshot):
    return {
        "order_id": str(snapshot.order_id),
        "reference": snapshot.order.reference,
        "restaurant_id": str(snapshot.order.restaurant_id),
        "terms_id": str(snapshot.terms_id) if snapshot.terms_id else None,
        "settlement_eligible": snapshot.settlement_eligible,
        "ineligible_reason": snapshot.ineligible_reason,
        "currency": snapshot.currency,
        "commission_basis": snapshot.commission_basis,
        "commission_rate_percent": _rate_str(snapshot.commission_rate_percent),
        "delivery_responsibility": snapshot.delivery_responsibility,
        "effective_delivery_owner": snapshot.effective_delivery_owner,
        "fee_allocation": snapshot.fee_allocation,
        "discount_funding": snapshot.discount_funding,
        "discount_platform_share_percent": _rate_str(snapshot.discount_platform_share_percent),
        "rounding_policy": snapshot.rounding_policy,
        "terms_effective_from": _iso(snapshot.terms_effective_from),
        "terms_effective_to": _iso(snapshot.terms_effective_to),
        "terms_approved_at": _iso(snapshot.terms_approved_at),
        "payout_evidence_ref": snapshot.payout_evidence_ref,
        "payout_evidence_signed_off_at": _iso(snapshot.payout_evidence_signed_off_at),
        "subtotal": _money_str(snapshot.subtotal),
        "fee": _money_str(snapshot.fee),
        "discount": _money_str(snapshot.discount),
        "total": _money_str(snapshot.total),
        "commission_basis_amount": _money_str(snapshot.commission_basis_amount),
        "platform_commission": _money_str(snapshot.platform_commission),
        "restaurant_merchandise_net": _money_str(snapshot.restaurant_merchandise_net),
        "fee_platform_amount": _money_str(snapshot.fee_platform_amount),
        "fee_restaurant_amount": _money_str(snapshot.fee_restaurant_amount),
        "fee_driver_amount": _money_str(snapshot.fee_driver_amount),
        "discount_platform_amount": _money_str(snapshot.discount_platform_amount),
        "discount_restaurant_amount": _money_str(snapshot.discount_restaurant_amount),
        "restaurant_net_amount": _money_str(snapshot.restaurant_net_amount),
        "platform_net_amount": _money_str(snapshot.platform_net_amount),
        "promotion": snapshot.order.promotion or {},
        "captured_at": _iso(snapshot.captured_at),
    }
