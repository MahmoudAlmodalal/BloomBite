from uuid import uuid4

from django.conf import settings
from django.db import models


def generate_case_reference():
    return f"SC-{uuid4().hex[:8].upper()}"


class SupportCase(models.Model):
    """Customer support case linked to one order, shaped for #112 replies and #113 triage."""

    class Topic(models.TextChoices):
        MISSING_ITEM = "missing_item", "Missing item"
        WRONG_ORDER = "wrong_order", "Wrong order"
        QUALITY = "quality", "Food quality"
        DELIVERY_ISSUE = "delivery_issue", "Delivery issue"
        PAYMENT_REFUND = "payment_refund", "Payment or refund"
        OTHER = "other", "Other"

    class Status(models.TextChoices):
        OPEN = "open", "Open"
        INVESTIGATING = "investigating", "Investigating"
        WAITING_CUSTOMER = "waiting_customer", "Waiting for customer"
        WAITING_SUPPORT = "waiting_support", "Waiting for support"
        ESCALATED = "escalated", "Escalated"
        RESOLVED = "resolved", "Resolved"
        CLOSED = "closed", "Closed"

    class EscalationTarget(models.TextChoices):
        NONE = "", "None"
        SENIOR_SUPPORT = "senior_support", "Senior support"
        OPERATIONS = "operations", "Operations"
        FINANCE = "finance", "Finance"

    class ResolutionOutcome(models.TextChoices):
        NONE = "", "None"
        RESOLVED_WITH_INFO = "resolved_with_info", "Resolved with explanation"
        CUSTOMER_ACTION_NEEDED = "customer_action_needed", "Resolved with customer action"
        ORDER_ISSUE_CONFIRMED = "order_issue_confirmed", "Order issue confirmed"
        NO_FAULT_FOUND = "no_fault_found", "No fault found"
        DUPLICATE = "duplicate", "Duplicate case"
        REFERRED_FINANCE = "referred_finance", "Referred for refund/credit review"
        OTHER = "other", "Other"

    class Priority(models.TextChoices):
        NORMAL = "normal", "Normal"
        HIGH = "high", "High"
        URGENT = "urgent", "Urgent"

    class Locale(models.TextChoices):
        AR = "ar", "Arabic"
        EN = "en", "English"

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    reference = models.CharField(max_length=24, unique=True, default=generate_case_reference)
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="support_cases"
    )
    order = models.ForeignKey(
        "orders.Order", on_delete=models.PROTECT, related_name="support_cases"
    )
    topic = models.CharField(max_length=32, choices=Topic, default=Topic.OTHER)
    subject = models.CharField(max_length=160, blank=True, default="")
    status = models.CharField(max_length=24, choices=Status, default=Status.OPEN)
    priority = models.CharField(max_length=16, choices=Priority, default=Priority.NORMAL)
    locale = models.CharField(max_length=2, choices=Locale, default=Locale.AR)
    submission_key = models.CharField(max_length=128)
    request_fingerprint = models.CharField(max_length=64)
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_support_cases",
    )
    assigned_at = models.DateTimeField(null=True, blank=True)
    escalated_to = models.CharField(
        max_length=24, choices=EscalationTarget, blank=True, default=""
    )
    escalated_at = models.DateTimeField(null=True, blank=True)
    escalation_reason = models.CharField(max_length=500, blank=True, default="")
    resolution_outcome = models.CharField(
        max_length=32, choices=ResolutionOutcome, blank=True, default=""
    )
    resolution_summary = models.CharField(max_length=1000, blank=True, default="")
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="resolved_support_cases",
    )
    resolved_at = models.DateTimeField(null=True, blank=True)
    reopened_at = models.DateTimeField(null=True, blank=True)
    reopen_count = models.PositiveIntegerField(default=0)
    last_customer_reply_at = models.DateTimeField(null=True, blank=True)
    last_support_reply_at = models.DateTimeField(null=True, blank=True)
    revision = models.PositiveBigIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at", "-id")
        constraints = (
            models.UniqueConstraint(
                fields=["customer", "submission_key"], name="unique_support_case_submission"
            ),
            models.CheckConstraint(
                condition=models.Q(
                    status__in=(
                        "open",
                        "investigating",
                        "waiting_customer",
                        "waiting_support",
                        "escalated",
                        "resolved",
                        "closed",
                    )
                ),
                name="support_case_status",
            ),
            models.CheckConstraint(
                condition=models.Q(
                    topic__in=(
                        "missing_item",
                        "wrong_order",
                        "quality",
                        "delivery_issue",
                        "payment_refund",
                        "other",
                    )
                ),
                name="support_case_topic",
            ),
            models.CheckConstraint(
                condition=models.Q(locale__in=("ar", "en")),
                name="support_case_locale",
            ),
            models.CheckConstraint(
                condition=models.Q(priority__in=("normal", "high", "urgent")),
                name="support_case_priority",
            ),
            models.CheckConstraint(
                condition=models.Q(escalated_to__in=("", "senior_support", "operations", "finance")),
                name="support_case_escalation_target",
            ),
            models.CheckConstraint(
                condition=models.Q(
                    resolution_outcome__in=(
                        "",
                        "resolved_with_info",
                        "customer_action_needed",
                        "order_issue_confirmed",
                        "no_fault_found",
                        "duplicate",
                        "referred_finance",
                        "other",
                    )
                ),
                name="support_case_resolution_outcome",
            ),
        )
        indexes = (
            models.Index(fields=["customer", "-created_at"], name="support_case_customer_idx"),
            models.Index(fields=["status", "-updated_at"], name="support_case_status_idx"),
            models.Index(
                fields=["assigned_to", "status", "-updated_at"], name="support_case_assignee_idx"
            ),
            models.Index(
                fields=["escalated_to", "status", "-updated_at"], name="support_case_escalated_idx"
            ),
        )

    def __str__(self):
        return f"SupportCase({self.reference}, {self.status})"


class SupportMessage(models.Model):
    """Thread message for a support case; internal messages stay strictly staff-only."""

    class AuthorRole(models.TextChoices):
        CUSTOMER = "customer", "Customer"
        SUPPORT = "support", "Support"
        SYSTEM = "system", "System"

    class Visibility(models.TextChoices):
        PUBLIC = "public", "Public"
        INTERNAL = "internal", "Internal"

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    case = models.ForeignKey(SupportCase, on_delete=models.PROTECT, related_name="messages")
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="support_messages",
    )
    author_role = models.CharField(max_length=16, choices=AuthorRole)
    visibility = models.CharField(max_length=16, choices=Visibility, default=Visibility.PUBLIC)
    body = models.TextField(max_length=2000)
    submission_key = models.CharField(max_length=128, blank=True, default="")
    request_fingerprint = models.CharField(max_length=64, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at", "id")
        constraints = (
            models.UniqueConstraint(
                fields=["case", "submission_key"],
                condition=~models.Q(submission_key=""),
                name="unique_support_message_submission",
            ),
            models.CheckConstraint(
                condition=models.Q(visibility__in=("public", "internal")),
                name="support_message_visibility",
            ),
            models.CheckConstraint(
                condition=models.Q(author_role__in=("customer", "support", "system")),
                name="support_message_author_role",
            ),
            models.CheckConstraint(
                condition=~models.Q(author_role="customer", visibility="internal"),
                name="support_msg_customer_public_only",
            ),
        )
        indexes = (
            models.Index(fields=["case", "visibility", "created_at"], name="support_msg_case_vis_idx"),
        )

    def __str__(self):
        return f"SupportMessage({self.case_id}, {self.author_role}, {self.visibility})"


class SupportCaseEvent(models.Model):
    """Immutable audit log of support case ownership, status, escalation, resolution and notes."""

    class EventType(models.TextChoices):
        CREATED = "created", "Created"
        ASSIGNED = "assigned", "Assigned"
        REASSIGNED = "reassigned", "Reassigned"
        INVESTIGATING = "investigating", "Investigation started"
        STATUS_CHANGED = "status_changed", "Status changed"
        ESCALATED = "escalated", "Escalated"
        PUBLIC_REPLY = "public_reply", "Public reply"
        CUSTOMER_REPLY = "customer_reply", "Customer reply"
        INTERNAL_NOTE = "internal_note", "Internal note"
        RESOLVED = "resolved", "Resolved"
        REOPENED = "reopened", "Reopened"
        CLOSED = "closed", "Closed"

    class Visibility(models.TextChoices):
        PUBLIC = "public", "Public"
        INTERNAL = "internal", "Internal"

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    case = models.ForeignKey(SupportCase, on_delete=models.PROTECT, related_name="events")
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="support_case_events",
    )
    actor_role = models.CharField(max_length=16, choices=SupportMessage.AuthorRole)
    event_type = models.CharField(max_length=24, choices=EventType)
    visibility = models.CharField(max_length=16, choices=Visibility, default=Visibility.INTERNAL)
    from_status = models.CharField(max_length=24, blank=True, default="")
    to_status = models.CharField(max_length=24, blank=True, default="")
    assignee = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_support_events",
    )
    previous_assignee = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="unassigned_support_events",
    )
    escalated_to = models.CharField(max_length=24, blank=True, default="")
    resolution_outcome = models.CharField(max_length=32, blank=True, default="")
    message = models.ForeignKey(
        SupportMessage,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="events",
    )
    submission_key = models.CharField(max_length=128, blank=True, default="")
    request_fingerprint = models.CharField(max_length=64, blank=True, default="")
    # Strictly staff-only rationale; never returned in customer serializers or notifications.
    internal_note = models.CharField(max_length=500, blank=True, default="")
    # Non-sensitive metadata safe for event inspection (never store internal note bodies here).
    metadata = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at", "id")
        constraints = (
            models.UniqueConstraint(
                fields=["case", "submission_key"],
                condition=~models.Q(submission_key=""),
                name="unique_support_event_submission",
            ),
            models.CheckConstraint(
                condition=models.Q(visibility__in=("public", "internal")),
                name="support_event_visibility",
            ),
            models.CheckConstraint(
                condition=models.Q(actor_role__in=("customer", "support", "system")),
                name="support_event_actor_role",
            ),
            models.CheckConstraint(
                condition=~models.Q(event_type="internal_note", visibility="public"),
                name="support_event_note_internal_only",
            ),
            models.CheckConstraint(
                condition=models.Q(
                    event_type__in=(
                        "created",
                        "assigned",
                        "reassigned",
                        "investigating",
                        "status_changed",
                        "escalated",
                        "public_reply",
                        "customer_reply",
                        "internal_note",
                        "resolved",
                        "reopened",
                        "closed",
                    )
                ),
                name="support_event_type",
            ),
        )
        indexes = (
            models.Index(fields=["case", "created_at", "id"], name="support_event_case_idx"),
            models.Index(fields=["case", "visibility", "created_at"], name="support_event_vis_idx"),
        )

    def __str__(self):
        return f"SupportCaseEvent({self.case_id}, {self.event_type}, {self.visibility})"


from .finance_models import SupportRefundEvent, SupportRefundRequest  # noqa: F401
