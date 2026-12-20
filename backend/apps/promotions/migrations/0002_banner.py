# Generated for promotions.Banner

import apps.catalog.validators.catalog
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("catalog", "0011_placements"),
        ("promotions", "0001_initial"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="Banner",
            fields=[
                (
                    "id",
                    models.AutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                ("title_en", models.CharField(max_length=120)),
                ("title_ar", models.CharField(max_length=120)),
                (
                    "image_url_en",
                    models.URLField(
                        max_length=2048,
                        validators=[apps.catalog.validators.catalog.validate_media_url],
                    ),
                ),
                (
                    "image_url_ar",
                    models.URLField(
                        max_length=2048,
                        validators=[apps.catalog.validators.catalog.validate_media_url],
                    ),
                ),
                ("starts_at", models.DateTimeField()),
                ("ends_at", models.DateTimeField()),
                ("is_active", models.BooleanField(default=True)),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "campaign",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="banners",
                        to="promotions.campaign",
                    ),
                ),
                (
                    "created_by",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="created_banners",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "item",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="promotion_banners",
                        to="catalog.menuitem",
                    ),
                ),
                (
                    "restaurant",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="promotion_banners",
                        to="catalog.restaurant",
                    ),
                ),
            ],
            options={
                "ordering": ("sort_order", "id"),
                "indexes": [
                    models.Index(
                        fields=["is_active", "starts_at", "ends_at"],
                        name="promo_banner_window_idx",
                    ),
                    models.Index(
                        fields=["sort_order", "id"],
                        name="promo_banner_order_idx",
                    ),
                ],
                "constraints": [
                    models.CheckConstraint(
                        condition=models.Q(("ends_at__gt", models.F("starts_at"))),
                        name="promotion_banner_window",
                    ),
                ],
            },
        ),
    ]
