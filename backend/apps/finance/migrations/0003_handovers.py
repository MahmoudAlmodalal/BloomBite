import uuid
from decimal import Decimal

import django.db.models.deletion
import django.utils.timezone
from django.conf import settings
from django.db import migrations, models

import apps.catalog.fields.money
import apps.catalog.validators.catalog


class Migration(migrations.Migration):
    dependencies = [
        ("delivery", "0003_driverlocation"),
        ("finance", "0002_ledger"),
        ("orders", "0011_saved"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="CashHandover",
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
                (
                    "currency",
                    models.CharField(
                        max_length=3,
                        validators=[apps.catalog.validators.catalog.validate_currency],
                    ),
                ),
                (
                    "amount",
                    apps.catalog.fields.money.AmountField(decimal_places=2, max_digits=12),
                ),
                ("reference", models.CharField(max_length=128, unique=True)),
                ("received_at", models.DateTimeField()),
                ("evidence", models.CharField(max_length=255)),
                ("recorded_at", models.DateTimeField(default=django.utils.timezone.now)),
                ("notes", models.CharField(blank=True, default="", max_length=500)),
                (
                    "driver",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="cash_handovers",
                        to="delivery.driver",
                    ),
                ),
                (
                    "order",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="cash_handovers",
                        to="orders.order",
                    ),
                ),
                (
                    "recorded_by",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="recorded_cash_handovers",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ("received_at", "id"),
                "indexes": [
                    models.Index(
                        fields=["order", "received_at"], name="handover_order_received_idx"
                    )
                ],
                "constraints": [
                    models.CheckConstraint(
                        condition=models.Q(("amount__gt", Decimal("0.00"))),
                        name="cash_handover_positive_amount",
                    ),
                    models.CheckConstraint(
                        condition=models.Q(("currency__regex", "^[A-Z]{3}$")),
                        name="cash_handover_currency_code",
                    ),
                    models.CheckConstraint(
                        condition=models.Q(("reference", ""), _negated=True),
                        name="cash_handover_nonempty_reference",
                    ),
                    models.CheckConstraint(
                        condition=models.Q(("evidence", ""), _negated=True),
                        name="cash_handover_nonempty_evidence",
                    ),
                ],
            },
        ),
        migrations.CreateModel(
            name="CashDispute",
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
                (
                    "currency",
                    models.CharField(
                        max_length=3,
                        validators=[apps.catalog.validators.catalog.validate_currency],
                    ),
                ),
                (
                    "amount",
                    apps.catalog.fields.money.AmountField(decimal_places=2, max_digits=12),
                ),
                ("reference", models.CharField(max_length=128, unique=True)),
                (
                    "status",
                    models.CharField(
                        choices=[("open", "Open"), ("resolved", "Resolved")],
                        default="open",
                        max_length=16,
                    ),
                ),
                (
                    "resolution",
                    models.CharField(
                        blank=True,
                        choices=[
                            ("upheld_owed", "Upheld (still owed)"),
                            ("cleared", "Cleared (verified)"),
                        ],
                        default="",
                        max_length=24,
                    ),
                ),
                ("reason", models.CharField(max_length=500)),
                ("evidence", models.CharField(max_length=255)),
                ("opened_at", models.DateTimeField(default=django.utils.timezone.now)),
                ("resolution_reason", models.CharField(blank=True, default="", max_length=500)),
                ("resolution_evidence", models.CharField(blank=True, default="", max_length=255)),
                ("resolved_at", models.DateTimeField(blank=True, null=True)),
                ("revision", models.PositiveBigIntegerField(default=1)),
                (
                    "driver",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="cash_disputes",
                        to="delivery.driver",
                    ),
                ),
                (
                    "opened_by",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="opened_cash_disputes",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "order",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="cash_disputes",
                        to="orders.order",
                    ),
                ),
                (
                    "resolved_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="resolved_cash_disputes",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ("opened_at", "id"),
                "indexes": [
                    models.Index(
                        fields=["order", "status"], name="cash_dispute_order_status_idx"
                    )
                ],
                "constraints": [
                    models.CheckConstraint(
                        condition=models.Q(("amount__gt", Decimal("0.00"))),
                        name="cash_dispute_positive_amount",
                    ),
                    models.CheckConstraint(
                        condition=models.Q(("currency__regex", "^[A-Z]{3}$")),
                        name="cash_dispute_currency_code",
                    ),
                    models.CheckConstraint(
                        condition=models.Q(("reference", ""), _negated=True),
                        name="cash_dispute_nonempty_reference",
                    ),
                    models.CheckConstraint(
                        condition=models.Q(("reason", ""), _negated=True),
                        name="cash_dispute_nonempty_reason",
                    ),
                    models.CheckConstraint(
                        condition=models.Q(("evidence", ""), _negated=True),
                        name="cash_dispute_nonempty_evidence",
                    ),
                    models.CheckConstraint(
                        condition=models.Q(
                            models.Q(
                                ("resolution", ""),
                                ("resolution_evidence", ""),
                                ("resolution_reason", ""),
                                ("resolved_at__isnull", True),
                                ("resolved_by__isnull", True),
                                ("status", "open"),
                            ),
                            models.Q(
                                ("resolution__in", ("upheld_owed", "cleared")),
                                ("resolved_at__isnull", False),
                                ("resolved_by__isnull", False),
                                ("status", "resolved"),
                                models.Q(("resolution_reason", ""), _negated=True),
                                models.Q(("resolution_evidence", ""), _negated=True),
                            ),
                            _connector="OR",
                        ),
                        name="cash_dispute_resolution_rule",
                    ),
                ],
            },
        ),
        migrations.RunSQL(
            sql="""
            CREATE FUNCTION finance_cashhandover_immutable() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'CashHandover is immutable' USING ERRCODE = '23001';
            END;
            $$ LANGUAGE plpgsql;
            CREATE TRIGGER finance_cashhandover_no_update_delete
                BEFORE UPDATE OR DELETE ON finance_cashhandover
                FOR EACH ROW EXECUTE FUNCTION finance_cashhandover_immutable();

            CREATE FUNCTION finance_cashdispute_protect_resolved() RETURNS trigger AS $$
            BEGIN
                IF TG_OP = 'DELETE' THEN
                    RAISE EXCEPTION 'CashDispute cannot be deleted' USING ERRCODE = '23001';
                END IF;
                IF OLD.status = 'resolved' THEN
                    RAISE EXCEPTION 'Resolved CashDispute is immutable' USING ERRCODE = '23001';
                END IF;
                RETURN NEW;
            END;
            $$ LANGUAGE plpgsql;
            CREATE TRIGGER finance_cashdispute_no_modify_resolved
                BEFORE UPDATE OR DELETE ON finance_cashdispute
                FOR EACH ROW EXECUTE FUNCTION finance_cashdispute_protect_resolved();
            """,
            reverse_sql="""
            DROP TRIGGER IF EXISTS finance_cashdispute_no_modify_resolved ON finance_cashdispute;
            DROP FUNCTION IF EXISTS finance_cashdispute_protect_resolved();
            DROP TRIGGER IF EXISTS finance_cashhandover_no_update_delete ON finance_cashhandover;
            DROP FUNCTION IF EXISTS finance_cashhandover_immutable();
            """,
        ),
    ]
