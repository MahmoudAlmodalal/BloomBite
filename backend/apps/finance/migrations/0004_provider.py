from decimal import Decimal
from uuid import uuid4

import apps.catalog.fields.money
import apps.catalog.validators.catalog
import django.db.models.deletion
import django.utils.timezone
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("finance", "0003_handovers"),
        ("orders", "0011_saved"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="ProviderReport",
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
                ("report_key", models.CharField(max_length=128, unique=True)),
                ("content_digest", models.CharField(max_length=64)),
                ("provider_name", models.CharField(default="simulator", max_length=64)),
                (
                    "currency",
                    models.CharField(
                        max_length=3,
                        validators=[apps.catalog.validators.catalog.validate_currency],
                    ),
                ),
                ("period_start", models.DateTimeField()),
                ("period_end", models.DateTimeField()),
                ("row_count", models.PositiveIntegerField(default=0)),
                ("imported_at", models.DateTimeField(default=django.utils.timezone.now)),
                (
                    "imported_by",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="provider_reports",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ("-imported_at", "id"),
                "indexes": [
                    models.Index(
                        fields=["currency", "period_start", "period_end"],
                        name="provider_rep_period_idx",
                    )
                ],
                "constraints": [
                    models.CheckConstraint(
                        condition=models.Q(("currency__regex", "^[A-Z]{3}$")),
                        name="provider_report_currency_code",
                    ),
                    models.CheckConstraint(
                        condition=models.Q(("report_key", ""), _negated=True),
                        name="provider_report_nonempty_key",
                    ),
                    models.CheckConstraint(
                        condition=models.Q(("period_end__gt", models.F("period_start"))),
                        name="provider_report_valid_window",
                    ),
                ],
            },
        ),
        migrations.CreateModel(
            name="ProviderRecord",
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
                ("line_number", models.PositiveIntegerField()),
                (
                    "record_type",
                    models.CharField(
                        choices=[("payment", "Payment"), ("refund", "Refund")],
                        max_length=16,
                    ),
                ),
                ("provider_reference", models.CharField(max_length=128)),
                (
                    "currency",
                    models.CharField(
                        max_length=3,
                        validators=[apps.catalog.validators.catalog.validate_currency],
                    ),
                ),
                ("reported_currency", models.CharField(blank=True, default="", max_length=3)),
                ("expected_currency", models.CharField(blank=True, default="", max_length=3)),
                (
                    "reported_amount",
                    apps.catalog.fields.money.AmountField(
                        blank=True, decimal_places=2, max_digits=12, null=True
                    ),
                ),
                (
                    "expected_amount",
                    apps.catalog.fields.money.AmountField(
                        blank=True, decimal_places=2, max_digits=12, null=True
                    ),
                ),
                ("reported_status", models.CharField(blank=True, default="", max_length=24)),
                ("expected_status", models.CharField(blank=True, default="", max_length=24)),
                ("reported_at", models.DateTimeField(blank=True, null=True)),
                (
                    "status",
                    models.CharField(
                        choices=[
                            ("matched", "Matched"),
                            ("missing", "Missing"),
                            ("duplicated", "Duplicated"),
                            ("mismatched", "Mismatched"),
                            ("disputed", "Disputed"),
                        ],
                        max_length=16,
                    ),
                ),
                ("detail_code", models.CharField(blank=True, default="", max_length=64)),
                ("revision", models.PositiveBigIntegerField(default=1)),
                (
                    "resolution",
                    models.CharField(
                        blank=True,
                        choices=[
                            ("release", "Release"),
                            ("dismiss", "Dismiss"),
                            ("hold", "Hold"),
                        ],
                        default="",
                        max_length=16,
                    ),
                ),
                ("resolution_evidence", models.CharField(blank=True, default="", max_length=255)),
                ("resolution_reason", models.CharField(blank=True, default="", max_length=500)),
                ("resolved_at", models.DateTimeField(blank=True, null=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "order",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="provider_records",
                        to="orders.order",
                    ),
                ),
                (
                    "payment_attempt",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="provider_records",
                        to="orders.paymentattempt",
                    ),
                ),
                (
                    "refund",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="provider_records",
                        to="orders.refund",
                    ),
                ),
                (
                    "report",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="records",
                        to="finance.providerreport",
                    ),
                ),
                (
                    "resolved_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="resolved_provider_records",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ("report__imported_at", "line_number", "id"),
                "indexes": [
                    models.Index(fields=["report", "status"], name="provider_rec_rep_status_idx"),
                    models.Index(
                        fields=["record_type", "provider_reference", "currency"],
                        name="provider_rec_lookup_idx",
                    ),
                    models.Index(fields=["order", "status"], name="provider_rec_order_idx"),
                ],
                "constraints": [
                    models.CheckConstraint(
                        condition=models.Q(("currency__regex", "^[A-Z]{3}$")),
                        name="provider_record_currency_code",
                    ),
                    models.CheckConstraint(
                        condition=models.Q(("provider_reference", ""), _negated=True),
                        name="provider_record_nonempty_ref",
                    ),
                    models.CheckConstraint(
                        condition=(
                            models.Q(("reported_amount__isnull", True))
                            | models.Q(("reported_amount__gte", Decimal("0.00")))
                        )
                        & (
                            models.Q(("expected_amount__isnull", True))
                            | models.Q(("expected_amount__gte", Decimal("0.00")))
                        ),
                        name="provider_record_nonneg_amt",
                    ),
                    models.CheckConstraint(
                        condition=models.Q(("resolved_at__isnull", True))
                        | (
                            models.Q(("resolution__in", ["release", "dismiss"]))
                            & ~models.Q(("resolution_evidence", ""))
                            & ~models.Q(("resolution_reason", ""))
                            & models.Q(("resolved_by__isnull", False))
                        ),
                        name="provider_record_resolved_ok",
                    ),
                    models.UniqueConstraint(
                        fields=["report", "line_number"],
                        name="unique_provider_report_line",
                    ),
                ],
            },
        ),
        migrations.CreateModel(
            name="ProviderDecision",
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
                    "decision",
                    models.CharField(
                        choices=[
                            ("release", "Release"),
                            ("dismiss", "Dismiss"),
                            ("hold", "Hold"),
                        ],
                        max_length=16,
                    ),
                ),
                ("previous_status", models.CharField(max_length=16)),
                ("previous_resolution", models.CharField(blank=True, default="", max_length=16)),
                ("evidence", models.CharField(max_length=255)),
                ("reason", models.CharField(max_length=500)),
                ("created_at", models.DateTimeField(default=django.utils.timezone.now)),
                (
                    "actor",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="provider_decisions",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "record",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="decisions",
                        to="finance.providerrecord",
                    ),
                ),
            ],
            options={
                "ordering": ("created_at", "id"),
                "constraints": [
                    models.CheckConstraint(
                        condition=models.Q(("evidence", ""), _negated=True),
                        name="provider_decision_evidence",
                    ),
                    models.CheckConstraint(
                        condition=models.Q(("reason", ""), _negated=True),
                        name="provider_decision_reason",
                    ),
                ],
            },
        ),
        migrations.RunSQL(
            sql="""
            CREATE FUNCTION finance_providerreport_immutable() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'ProviderReport is immutable' USING ERRCODE = '23001';
            END;
            $$ LANGUAGE plpgsql;
            CREATE TRIGGER finance_providerreport_no_update_delete
                BEFORE UPDATE OR DELETE ON finance_providerreport
                FOR EACH ROW EXECUTE FUNCTION finance_providerreport_immutable();
            CREATE FUNCTION finance_providerdecision_immutable() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'ProviderDecision is immutable' USING ERRCODE = '23001';
            END;
            $$ LANGUAGE plpgsql;
            CREATE TRIGGER finance_providerdecision_no_update_delete
                BEFORE UPDATE OR DELETE ON finance_providerdecision
                FOR EACH ROW EXECUTE FUNCTION finance_providerdecision_immutable();
            """,
            reverse_sql="""
            DROP TRIGGER IF EXISTS finance_providerdecision_no_update_delete ON finance_providerdecision;
            DROP FUNCTION IF EXISTS finance_providerdecision_immutable();
            DROP TRIGGER IF EXISTS finance_providerreport_no_update_delete ON finance_providerreport;
            DROP FUNCTION IF EXISTS finance_providerreport_immutable();
            """,
        ),
    ]
