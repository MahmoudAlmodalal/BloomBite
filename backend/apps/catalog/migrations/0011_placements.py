# Generated manually for BB-11.4 (#64)

import uuid

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [  # noqa: RUF012
        ("catalog", "0010_categories"),
    ]

    operations = [  # noqa: RUF012
        migrations.CreateModel(
            name="HomePlacement",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                ("target_type", models.CharField(max_length=16)),
                ("target_id", models.UUIDField()),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={
                "db_table": "home_placements",
                "ordering": ["sort_order", "id"],
                "indexes": [
                    models.Index(
                        fields=["sort_order", "id"],
                        name="home_placem_sort_or_8280be_idx",
                    ),
                ],
                "constraints": [
                    models.CheckConstraint(
                        condition=models.Q(target_type__in=["restaurant", "product"]),
                        name="placement_target_type",
                    ),
                    models.UniqueConstraint(
                        fields=["target_type", "target_id"],
                        name="placement_unique_target",
                    ),
                ],
            },
        ),
    ]
