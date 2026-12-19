# Generated manually to match Favorite model with explicit dependency on 0005_savedaddress.

from typing import ClassVar

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies: ClassVar[list[tuple[str, str]]] = [
        ("accounts", "0005_savedaddress"),
    ]

    operations: ClassVar[list[migrations.operations.base.Operation]] = [
        migrations.CreateModel(
            name="Favorite",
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
                (
                    "target_type",
                    models.CharField(
                        choices=[("restaurant", "Restaurant"), ("product", "Product")],
                        max_length=16,
                    ),
                ),
                ("target_id", models.UUIDField()),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "owner",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="favorites",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ("-created_at", "-id"),
                "indexes": [
                    models.Index(
                        fields=["owner", "created_at", "id"],
                        name="favorite_owner_order",
                    ),
                ],
                "constraints": [
                    models.UniqueConstraint(
                        fields=("owner", "target_type", "target_id"),
                        name="unique_account_favorite",
                    ),
                    models.CheckConstraint(
                        condition=models.Q(("target_type__in", ("restaurant", "product"))),
                        name="valid_favorite_target_type",
                    ),
                ],
            },
        ),
    ]
