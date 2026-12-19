import uuid

import django.db.models.deletion
from django.db import migrations, models

import apps.catalog.validators.catalog


class Migration(migrations.Migration):
    dependencies = [
        ("catalog", "0009_orderingpause"),
    ]

    operations = [
        migrations.CreateModel(
            name="MarketplaceCategory",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4, editable=False, primary_key=True, serialize=False
                    ),
                ),
                (
                    "slug",
                    models.CharField(
                        max_length=80,
                        unique=True,
                        validators=[apps.catalog.validators.catalog.validate_slug],
                    ),
                ),
                (
                    "name_ar",
                    models.TextField(validators=[apps.catalog.validators.catalog.validate_text]),
                ),
                (
                    "name_en",
                    models.TextField(validators=[apps.catalog.validators.catalog.validate_text]),
                ),
                ("sort_order", models.PositiveIntegerField(default=0)),
                (
                    "image_url",
                    models.URLField(
                        blank=True,
                        max_length=2048,
                        null=True,
                        validators=[apps.catalog.validators.catalog.validate_media_url],
                    ),
                ),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={
                "db_table": "marketplace_categories",
                "ordering": ["sort_order", "id"],
                "indexes": [
                    models.Index(
                        fields=["sort_order", "id"], name="marketplace_sort_or_54078c_idx"
                    )
                ],
                "constraints": [
                    models.CheckConstraint(
                        condition=models.Q(("name_ar__regex", "\\S"), ("name_en__regex", "\\S")),
                        name="marketplace_category_nonempty_names",
                    ),
                    models.CheckConstraint(
                        condition=models.Q(("slug__regex", "^[a-z0-9]+(-[a-z0-9]+)*$")),
                        name="marketplace_category_slug",
                    ),
                ],
            },
        ),
        migrations.CreateModel(
            name="CategoryAssignment",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4, editable=False, primary_key=True, serialize=False
                    ),
                ),
                (
                    "target_type",
                    models.CharField(
                        choices=[("restaurant", "Restaurant"), ("product", "Product")],
                        max_length=16,
                    ),
                ),
                ("target_id", models.UUIDField()),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "category",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="assignments",
                        to="catalog.marketplacecategory",
                    ),
                ),
            ],
            options={
                "db_table": "marketplace_category_assignments",
                "ordering": ["sort_order", "id"],
                "indexes": [
                    models.Index(
                        fields=["category", "sort_order", "id"],
                        name="marketplace_categor_c94165_idx",
                    )
                ],
                "constraints": [
                    models.UniqueConstraint(
                        fields=("category", "target_type", "target_id"),
                        name="category_assignment_unique_target",
                    ),
                    models.CheckConstraint(
                        condition=models.Q(("target_type__in", ["restaurant", "product"])),
                        name="category_assignment_target_type",
                    ),
                ],
            },
        ),
    ]
