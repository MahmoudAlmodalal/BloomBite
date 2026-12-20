"""Database models for support-to-finance refund requests and immutable audit events."""

from uuid import uuid4

from django.conf import settings
from django.db import models


class SupportRefundRequest(models.Model):
    """Support-documented refund request tracked through the existing finance workflow."""

    class Status(models.TextChoices):
        REQUESTED = "requested", "Requested"
        PENDING = "pending", "Pending"
        FAILED = "failed", "Failed"
        REJECTED = "rejected", "Rejected"
        COMPLETED = "completed", "Completed"

    OPEN_STATUSES = (Status.REQUESTED, Status.PENDING, Status.FAILED)

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    case = models.ForeignKey(
        "support.SupportCase", on_delete=models.PROTECT, related_name="refund_requests"
    )
    order = models.ForeignKey(
        "orders.Order", on_delete=models.PROTECT, related_name="support_refund_requests"
    )
    escalation_event = models.ForeignKey(
        "support.SupportCaseEvent",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="refund_requests",
    )
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="submitted_support_refunds",
    )
    payment_method = models.CharField(max_length=32)
    claim = models.CharField(max_length=64, unique=True)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=8)
    # Strictly staff-only rationale; never exposed to customers or notifications.
    rationale = models.CharField(max_length=500)
    # Deterministic reason forwarded to apps.orders Refund/CashReimbursement on approval/retry.
    order_reason = models.CharField(max_length=500)
    status = models.CharField(max_length=16, choices=Status, default=Status.REQUESTED)
    refund = models.OneToOneField(
        "orders.Refund",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="support_request",
    )
    cash_reimbursement = models.OneToOneField(
        "orders.CashReimbursement",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="support_request",
    )
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="decided_support_refunds",
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    # Strictly staff-only finance evidence/decision note; never exposed to customers.
    decision_evidence = models.CharField(max_length=500, blank=True, default="")
    confirmed_at = models.DateTimeField(null=True, blank=True)
    submission_key = models.CharField(max_length=128)
    escalation_key = models.CharField(max_length=128)
    request_fingerprint = models.CharField(max_length=64)
    revision = models.PositiveBigIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at", "-id")
        constraints = (
            models.CheckConstraint(
                condition=models.Q(amount__gt=0), name="support_refund_positive_amount"
            ),
            models.CheckConstraint(
                condition=models.Q(
                    status__in=("requested", "pending", "failed", "rejected", "completed")
                ),
                name="support_refund_status",
            ),
            models.CheckConstraint(
                condition=models.Q(
                    payment_method__in=("cash_on_delivery", "electronic", "apple_pay")
                ),
                name="support_refund_payment_method",
            ),
            models.CheckConstraint(
                condition=~(
                    models.Q(refund__isnull=False) & models.Q(cash_reimbursement__isnull=False)
                ),
                name="support_refund_single_target",
            ),
            models.CheckConstraint(
                condition=models.Q(status__in=("requested", "rejected"))
                | models.Q(refund__isnull=False)
                | models.Q(cash_reimbursement__isnull=False),
                name="support_refund_linked_record",
            ),
            models.UniqueConstraint(
                fields=["case", "submission_key"], name="unique_support_refund_submission"
            ),
            models.UniqueConstraint(
                fields=["case", "escalation_key"],
                condition=~models.Q(status="rejected"),
                name="unique_support_refund_escalation",
            ),
            models.UniqueConstraint(
                fields=["case"],
                condition=models.Q(status__in=("requested", "pending", "failed")),
                name="one_open_support_refund_per_case",
            ),
        )
        indexes = (
            models.Index(fields=["status", "-updated_at"], name="support_refund_status_idx"),
            models.Index(fields=["case", "-created_at"], name="support_refund_case_idx"),
            models.Index(fields=["order", "-created_at"], name="support_refund_order_idx"),
        )

    def __str__(self):
        return f"SupportRefundRequest({self.claim}, {self.status})"


class SupportRefundEvent(models.Model):
    """Immutable audit log of support refund request submissions, decisions, and syncs."""

    class ActorRole(models.TextChoices):
        SUPPORT = "support", "Support"
        FINANCE = "finance", "Finance"
        SYSTEM = "system", "System"

    class EventType(models.TextChoices):
        REQUESTED = "requested", "Requested"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        PENDING = "pending", "Pending"
        FAILED = "failed", "Failed"
        RETRIED = "retried", "Retried"
        COMPLETED = "completed", "Completed"
        RECONCILED = "reconciled", "Reconciled"

    class Visibility(models.TextChoices):
        INTERNAL = "internal", "Internal"
        PUBLIC = "public", "Public"

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    refund_request = models.ForeignKey(
        SupportRefundRequest, on_delete=models.PROTECT, related_name="events"
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="support_refund_events",
    )
    actor_role = models.CharField(max_length=16, choices=ActorRole)
    event_type = models.CharField(max_length=24, choices=EventType)
    visibility = models.CharField(max_length=16, choices=Visibility, default=Visibility.INTERNAL)
    from_status = models.CharField(max_length=16, blank=True, default="")
    to_status = models.CharField(max_length=16, blank=True, default="")
    # Strictly staff-only rationale/evidence; never returned to customers or notifications.
    evidence = models.CharField(max_length=500, blank=True, default="")
    submission_key = models.CharField(max_length=128, blank=True, default="")
    request_fingerprint = models.CharField(max_length=64, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at", "id")
        constraints = (
            models.UniqueConstraint(
                fields=["refund_request", "submission_key"],
                condition=~models.Q(submission_key=""),
                name="unique_support_refund_event_key",
            ),
            models.CheckConstraint(
                condition=models.Q(actor_role__in=("support", "finance", "system")),
                name="support_refund_event_actor",
            ),
            models.CheckConstraint(
                condition=models.Q(visibility__in=("internal", "public")),
                name="support_refund_event_vis",
            ),
            models.CheckConstraint(
                condition=models.Q(
                    event_type__in=(
                        "requested",
                        "approved",
                        "rejected",
                        "pending",
                        "failed",
                        "retried",
                        "completed",
                        "reconciled",
                    )
                ),
                name="support_refund_event_type",
            ),
            models.CheckConstraint(
                condition=~models.Q(event_type="requested", visibility="public"),
                name="support_refund_req_internal",
            ),
        )
        indexes = (
            models.Index(
                fields=["refund_request", "created_at", "id"], name="support_refund_evt_req_idx"
            ),
        )

    def __str__(self):
        return f"SupportRefundEvent({self.refund_request_id}, {self.event_type})"
