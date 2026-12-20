from decimal import Decimal
from uuid import uuid4

import django.db.models.deletion
import django.utils.timezone
from django.conf import settings
from django.db import migrations, models
from django.db.models import F, Q

import apps.catalog.fields.money
import apps.catalog.validators.catalog


class Migration(migrations.Migration):
    dependencies = [
        ("catalog", "0011_placements"),
        ("delivery", "0003_driverlocation"),
        ("finance", "0004_provider"),
        ("orders", "0011_saved"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="SettlementBatch",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                (
                    "beneficiary_type",
                    models.CharField(
                        choices=[("restaurant", "Restaurant"), ("driver", "Driver")],
                        max_length=16,
                    ),
                ),
                (
                    "currency",
                    models.CharField(
                        max_length=3,
                        validators=[apps.catalog.validators.catalog.validate_currency],
                    ),
                ),
                ("period_start", models.DateTimeField()),
                ("period_end", models.DateTimeField()),
                (
                    "status",
                    models.CharField(
                        choices=[
                            ("pending_review", "Pending review"),
                            ("returned", "Returned"),
                            ("approved", "Approved"),
                        ],
                        default="pending_review",
                        max_length=16,
                    ),
                ),
                ("submission", models.PositiveIntegerField(default=1)),
                ("revision", models.PositiveBigIntegerField(default=1)),
                (
                    "total_amount",
                    apps.catalog.fields.money.AmountField(
                        decimal_places=2,
                        default=Decimal("0.00"),
                        max_digits=12,
                    ),
                ),
                (
                    "carry_in_amount",
                    apps.catalog.fields.money.AmountField(
                        decimal_places=2,
                        default=Decimal("0.00"),
                        max_digits=12,
                    ),
                ),
                ("entry_count", models.PositiveIntegerField(default=0)),
                ("prepared_at", models.DateTimeField(default=django.utils.timezone.now)),
                ("submitted_at", models.DateTimeField(default=django.utils.timezone.now)),
                ("reviewed_at", models.DateTimeField(blank=True, null=True)),
                ("return_reason", models.CharField(blank=True, default="", max_length=500)),
                ("notes", models.CharField(blank=True, default="", max_length=500)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "driver",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="settlement_batches",
                        to="delivery.driver",
                    ),
                ),
                (
                    "prepared_by",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="prepared_settlement_batches",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "restaurant",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="settlement_batches",
                        to="catalog.restaurant",
                    ),
                ),
                (
                    "reviewed_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="reviewed_settlement_batches",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "submitted_by",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="submitted_settlement_batches",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ("-prepared_at", "id"),
                "indexes": [
                    models.Index(
                        fields=["beneficiary_type", "currency", "period_start", "period_end"],
                        name="batch_beneficiary_period_idx",
                    ),
                    models.Index(
                        fields=["status", "prepared_at"],
                        name="batch_status_idx",
                    ),
                ],
                "constraints": [
                    models.CheckConstraint(
                        condition=(
                            Q(
                                beneficiary_type="restaurant",
                                restaurant__isnull=False,
                                driver__isnull=True,
                            )
                            | Q(
                                beneficiary_type="driver",
                                driver__isnull=False,
                                restaurant__isnull=True,
                            )
                        ),
                        name="batch_beneficiary_xor",
                    ),
                    models.CheckConstraint(
                        condition=Q(currency__regex=r"^[A-Z]{3}$"),
                        name="batch_currency_code",
                    ),
                    models.CheckConstraint(
                        condition=Q(period_end__gt=F("period_start")),
                        name="batch_valid_window",
                    ),
                    models.CheckConstraint(
                        condition=~Q(status="returned") | ~Q(return_reason=""),
                        name="batch_return_reason_required",
                    ),
                    models.CheckConstraint(
                        condition=Q(status="pending_review")
                        | (Q(reviewed_by__isnull=False) & Q(reviewed_at__isnull=False)),
                        name="batch_review_fields_rule",
                    ),
                    models.CheckConstraint(
                        condition=~Q(status="approved")
                        | (~Q(reviewed_by=F("prepared_by")) & ~Q(reviewed_by=F("submitted_by"))),
                        name="batch_no_self_approval",
                    ),
                ],
            },
        ),
        migrations.CreateModel(
            name="SettlementBatchItem",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                ("submission", models.PositiveIntegerField(default=1)),
                (
                    "amount",
                    apps.catalog.fields.money.AmountField(decimal_places=2, max_digits=12),
                ),
                (
                    "beneficiary_type",
                    models.CharField(
                        choices=[("restaurant", "Restaurant"), ("driver", "Driver")],
                        max_length=16,
                    ),
                ),
                ("is_carry_in", models.BooleanField(default=False)),
                ("entry_posted_at", models.DateTimeField()),
                ("active", models.BooleanField(default=True)),
                (
                    "batch",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="items",
                        to="finance.settlementbatch",
                    ),
                ),
                (
                    "ledger_entry",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="batch_items",
                        to="finance.ledgerentry",
                    ),
                ),
                (
                    "order",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="batch_items",
                        to="orders.order",
                    ),
                ),
            ],
            options={
                "ordering": ("entry_posted_at", "id"),
                "indexes": [
                    models.Index(
                        fields=["batch", "submission"],
                        name="batch_item_batch_sub_idx",
                    ),
                    models.Index(
                        fields=["order"],
                        name="batch_item_order_idx",
                    ),
                ],
                "constraints": [
                    models.UniqueConstraint(
                        condition=Q(active=True),
                        fields=("ledger_entry", "beneficiary_type"),
                        name="unique_active_batch_entry_type",
                    ),
                    models.UniqueConstraint(
                        fields=("batch", "submission", "ledger_entry"),
                        name="unique_batch_sub_entry",
                    ),
                    models.CheckConstraint(
                        condition=~Q(amount=Decimal("0.00")),
                        name="batch_item_nonzero_amount",
                    ),
                ],
            },
        ),
        migrations.CreateModel(
            name="SettlementBatchDecision",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                (
                    "action",
                    models.CharField(
                        choices=[
                            ("prepare", "Prepare"),
                            ("resubmit", "Resubmit"),
                            ("approve", "Approve"),
                            ("return", "Return"),
                        ],
                        max_length=16,
                    ),
                ),
                ("submission", models.PositiveIntegerField(default=1)),
                ("revision", models.PositiveBigIntegerField()),
                ("previous_status", models.CharField(blank=True, default="", max_length=16)),
                (
                    "new_status",
                    models.CharField(
                        choices=[
                            ("pending_review", "Pending review"),
                            ("returned", "Returned"),
                            ("approved", "Approved"),
                        ],
                        max_length=16,
                    ),
                ),
                (
                    "total_amount",
                    apps.catalog.fields.money.AmountField(decimal_places=2, max_digits=12),
                ),
                (
                    "carry_in_amount",
                    apps.catalog.fields.money.AmountField(
                        decimal_places=2,
                        default=Decimal("0.00"),
                        max_digits=12,
                    ),
                ),
                ("entry_count", models.PositiveIntegerField(default=0)),
                ("reason", models.CharField(blank=True, default="", max_length=500)),
                ("created_at", models.DateTimeField(default=django.utils.timezone.now)),
                (
                    "actor",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="settlement_batch_decisions",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "batch",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="decisions",
                        to="finance.settlementbatch",
                    ),
                ),
            ],
            options={
                "ordering": ("created_at", "id"),
                "constraints": [
                    models.CheckConstraint(
                        condition=~Q(action="return") | ~Q(reason=""),
                        name="batch_decision_return_reason",
                    ),
                ],
            },
        ),
    ]
