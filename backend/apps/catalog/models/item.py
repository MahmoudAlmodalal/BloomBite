from decimal import Decimal

from django.core.validators import MinValueValidator
from django.db import models

from ..fields.money import AmountField
from ..validators.catalog import validate_currency, validate_media_url
from .base import DescribedEntry
from .section import MenuSection


class MenuItem(DescribedEntry):
    section = models.ForeignKey(MenuSection, on_delete=models.RESTRICT, related_name="items")
    price_amount = AmountField(max_digits=12, decimal_places=2, validators=[MinValueValidator(0)])
    currency = models.CharField(max_length=3, validators=[validate_currency])
    groups = models.JSONField(default=list, blank=True)
    image_url = models.URLField(
        max_length=2048, blank=True, null=True, validators=[validate_media_url]
    )

    class Meta(DescribedEntry.Meta):
        db_table = "menu_items"
        constraints = [
            *DescribedEntry.Meta.constraints,
            models.CheckConstraint(
                condition=models.Q(price_amount__gte=0, price_amount__lte=Decimal("9999999999.99")),
                name="item_price_range",
            ),
            models.CheckConstraint(
                condition=models.Q(currency__regex="^[A-Z]{3}$"), name="item_currency"
            ),
        ]
        indexes = [models.Index(fields=["section", "is_visible", "sort_order", "id"])]
