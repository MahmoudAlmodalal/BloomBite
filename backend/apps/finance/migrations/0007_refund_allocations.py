# Generated manually for #119 RefundLineAllocation

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("finance", "0006_payouts"),
        ("orders", "0012_order_promotion"),
    ]

    operations = [
        migrations.CreateModel(
            name="RefundLineAllocation",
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
                ("lines", models.JSONField(default=list)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "cash_reimbursement",
                    models.OneToOneField(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="line_allocation",
                        to="orders.cashreimbursement",
                    ),
                ),
                (
                    "order",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="refund_line_allocations",
                        to="orders.order",
                    ),
                ),
                (
                    "refund",
                    models.OneToOneField(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="line_allocation",
                        to="orders.refund",
                    ),
                ),
            ],
            options={
                "constraints": [
                    models.CheckConstraint(
                        condition=models.Q(
                            models.Q(
                                ("cash_reimbursement__isnull", True),
                                ("refund__isnull", False),
                            ),
                            models.Q(
                                ("cash_reimbursement__isnull", False),
                                ("refund__isnull", True),
                            ),
                            _connector="OR",
                        ),
                        name="refund_line_alloc_one_target",
                    ),
                ],
            },
        ),
    ]
