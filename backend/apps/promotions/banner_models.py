"""Scheduled bilingual promotional banners linked to approved campaigns."""

from django.conf import settings
from django.db import models

from apps.catalog.validators.catalog import validate_media_url


class Banner(models.Model):
    """A home-screen placement linking an approved campaign to a live destination."""

    campaign = models.ForeignKey(
        "promotions.Campaign",
        on_delete=models.PROTECT,
        related_name="banners",
    )
    restaurant = models.ForeignKey(
        "catalog.Restaurant",
        on_delete=models.PROTECT,
        related_name="promotion_banners",
    )
    item = models.ForeignKey(
        "catalog.MenuItem",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="promotion_banners",
    )
    title_en = models.CharField(max_length=120)
    title_ar = models.CharField(max_length=120)
    image_url_en = models.URLField(max_length=2048, validators=[validate_media_url])
    image_url_ar = models.URLField(max_length=2048, validators=[validate_media_url])
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=0)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="created_banners",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        app_label = "promotions"
        ordering = ("sort_order", "id")
        constraints = (
            models.CheckConstraint(
                condition=models.Q(ends_at__gt=models.F("starts_at")),
                name="promotion_banner_window",
            ),
        )
        indexes = (
            models.Index(
                fields=["is_active", "starts_at", "ends_at"],
                name="promo_banner_window_idx",
            ),
            models.Index(
                fields=["sort_order", "id"],
                name="promo_banner_order_idx",
            ),
        )

    def __str__(self):
        return f"Banner({self.pk}, {self.title_en})"
