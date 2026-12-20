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
        WAITING_CUSTOMER = "waiting_customer", "Waiting for customer"
        WAITING_SUPPORT = "waiting_support", "Waiting for support"
        RESOLVED = "resolved", "Resolved"
        CLOSED = "closed", "Closed"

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
    locale = models.CharField(max_length=2, choices=Locale, default=Locale.AR)
    submission_key = models.CharField(max_length=128)
    request_fingerprint = models.CharField(max_length=64)
    resolved_at = models.DateTimeField(null=True, blank=True)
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
                    status__in=("open", "waiting_customer", "waiting_support", "resolved", "closed")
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
        )
        indexes = (
            models.Index(fields=["customer", "-created_at"], name="support_case_customer_idx"),
            models.Index(fields=["status", "-updated_at"], name="support_case_status_idx"),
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
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at", "id")
        constraints = (
            models.CheckConstraint(
                condition=models.Q(visibility__in=("public", "internal")),
                name="support_message_visibility",
            ),
            models.CheckConstraint(
                condition=models.Q(author_role__in=("customer", "support", "system")),
                name="support_message_author_role",
            ),
        )
        indexes = (
            models.Index(fields=["case", "visibility", "created_at"], name="support_msg_case_vis_idx"),
        )

    def __str__(self):
        return f"SupportMessage({self.case_id}, {self.author_role}, {self.visibility})"
