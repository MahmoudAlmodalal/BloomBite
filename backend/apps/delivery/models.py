from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import F, Q

from apps.catalog.fields.money import AmountField
from apps.catalog.validators.catalog import validate_currency

MODES = ("platform", "merchant")


class DeliveryZone(models.Model):
    restaurant = models.ForeignKey("catalog.Restaurant", on_delete=models.CASCADE)
    name = models.CharField(max_length=100)
    south = models.DecimalField(max_digits=9, decimal_places=6)
    north = models.DecimalField(max_digits=9, decimal_places=6)
    west = models.DecimalField(max_digits=9, decimal_places=6)
    east = models.DecimalField(max_digits=9, decimal_places=6)
    priority = models.PositiveIntegerField()
    enabled = models.BooleanField(default=False)
    selected_mode = models.CharField(max_length=8, blank=True, default="")
    revision = models.PositiveBigIntegerField(default=1)

    class Meta:
        ordering = ("-priority",)
        constraints = (
            models.UniqueConstraint(
                fields=["restaurant", "priority"], name="delivery_priority_per_restaurant"
            ),
            models.CheckConstraint(
                condition=Q(
                    south__gte=-90,
                    south__lt=F("north"),
                    north__lte=90,
                    west__gte=-180,
                    west__lt=F("east"),
                    east__lte=180,
                ),
                name="delivery_valid_rectangle",
            ),
            models.CheckConstraint(
                condition=Q(selected_mode__in=("", *MODES)), name="delivery_valid_selection"
            ),
        )

    def __str__(self):
        return self.name


class DeliveryOptions(models.QuerySet):
    def available(self):
        return self.filter(
            enabled=True, zone__enabled=True, currency__in=settings.CATALOG_CURRENCIES
        )

    def for_point(self, restaurant, latitude, longitude):
        return (
            self.available()
            .select_related("zone")
            .filter(
                zone__restaurant=restaurant,
                mode=F("zone__selected_mode"),
                zone__south__lte=latitude,
                zone__north__gte=latitude,
                zone__west__lte=longitude,
                zone__east__gte=longitude,
            )
            .order_by("-zone__priority")
            .first()
        )


class DeliveryOption(models.Model):
    zone = models.ForeignKey(DeliveryZone, on_delete=models.CASCADE, related_name="options")
    mode = models.CharField(max_length=8)
    enabled = models.BooleanField(default=False)
    fee = AmountField(max_digits=12, decimal_places=2, validators=[MinValueValidator(0)])
    minimum_subtotal = AmountField(
        max_digits=12, decimal_places=2, validators=[MinValueValidator(0)]
    )
    currency = models.CharField(max_length=3, validators=[validate_currency])

    objects = DeliveryOptions.as_manager()

    class Meta:
        constraints = (
            models.UniqueConstraint(fields=["zone", "mode"], name="delivery_mode_per_zone"),
            models.CheckConstraint(
                condition=Q(
                    mode__in=MODES,
                    currency__regex=r"^[A-Z]{3}$",
                    fee__gte=0,
                    fee__lte=Decimal("9999999999.99"),
                    minimum_subtotal__gte=0,
                    minimum_subtotal__lte=Decimal("9999999999.99"),
                ),
                name="delivery_valid_terms",
            ),
        )

    def __str__(self):
        return f"{self.zone_id} / {self.mode}"


def fleet_enabled(mode):
    return (mode == "platform" and settings.PLATFORM_DRIVERS_ENABLED) or (
        mode == "merchant" and settings.MERCHANT_DRIVERS_ENABLED
    )


class DriverQuerySet(models.QuerySet):
    def approved(self):
        return self.filter(
            approved=True,
            grant__role="driver",
            grant__active=True,
            grant__user__is_active=True,
            grant__user__is_verified=True,
            grant__user__closed_at=None,
        )

    def eligible_for(self, mode, restaurant_id):
        """Use the order's frozen mode and restaurant, never the driver's choice."""
        if not fleet_enabled(mode) or (mode == "merchant" and not restaurant_id):
            return self.none()
        return self.approved().filter(
            available=True, restaurant_id=restaurant_id if mode == "merchant" else None
        )


class Driver(models.Model):
    # A driver grant without a roster entry is awaiting approval.
    grant = models.OneToOneField("accounts.Grant", on_delete=models.CASCADE)
    restaurant = models.ForeignKey("catalog.Restaurant", null=True, on_delete=models.CASCADE)
    approved = models.BooleanField(default=False)
    available = models.BooleanField(default=False)
    objects = DriverQuerySet.as_manager()

    class Meta:
        constraints = (
            models.CheckConstraint(
                condition=Q(approved=True) | Q(available=False), name="available_driver_approved"
            ),
        )

    def __str__(self):
        return f"Driver {self.grant_id}"

    @property
    def mode(self):
        return "merchant" if self.restaurant_id else "platform"


class DriverLocation(models.Model):
    """Only the latest confirmed fix, removed when the handoff ends."""

    offer = models.OneToOneField("orders.TripOffer", on_delete=models.CASCADE, primary_key=True)
    latitude = models.FloatField()
    longitude = models.FloatField()
    recorded_at = models.DateTimeField()

    def __str__(self):
        return f"DriverLocation({self.offer_id})"
