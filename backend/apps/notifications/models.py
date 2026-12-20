from uuid import uuid4

from django.conf import settings
from django.db import models
from django.utils import timezone


class NotificationEvent(models.Model):
    STATUS_PENDING = "pending"
    STATUS_DELIVERED = "delivered"
    STATUS_FAILED = "failed"
    STATUS_CHOICES = (
        (STATUS_PENDING, "Pending"),
        (STATUS_DELIVERED, "Delivered"),
        (STATUS_FAILED, "Failed"),
    )

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    event_key = models.CharField(max_length=160, unique=True)
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notification_events"
    )
    kind = models.CharField(max_length=64)
    order_id = models.UUIDField(null=True, blank=True)
    case_reference = models.CharField(max_length=64, blank=True, default="")
    payload = models.JSONField(default=dict)
    status = models.CharField(max_length=16, choices=STATUS_CHOICES, default=STATUS_PENDING)
    attempts = models.PositiveIntegerField(default=0)
    next_attempt_at = models.DateTimeField(default=timezone.now)
    last_error = models.CharField(max_length=256, blank=True, default="")
    delivered_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = (
            models.CheckConstraint(
                condition=models.Q(status__in=("pending", "delivered", "failed")),
                name="notif_event_valid_status",
            ),
        )
        indexes = (
            models.Index(
                fields=["status", "next_attempt_at", "created_at"], name="notif_event_due_idx"
            ),
            models.Index(
                fields=["recipient", "status", "next_attempt_at"], name="notif_event_recip_due_idx"
            ),
        )

    def __str__(self):
        return f"NotificationEvent({self.kind}, {self.status})"


class InboxEntry(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    event = models.OneToOneField(NotificationEvent, on_delete=models.CASCADE, related_name="entry")
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="inbox_entries"
    )
    kind = models.CharField(max_length=64)
    order_id = models.UUIDField(null=True, blank=True)
    case_reference = models.CharField(max_length=64, blank=True, default="")
    message_en = models.TextField()
    message_ar = models.TextField()
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ("-created_at", "-id")
        indexes = (
            models.Index(
                fields=["recipient", "-created_at", "-id"], name="inbox_recipient_order_idx"
            ),
            models.Index(
                fields=["recipient", "read_at", "-created_at"], name="inbox_recipient_read_idx"
            ),
        )

    def __str__(self):
        return f"InboxEntry({self.kind}, recipient={self.recipient_id})"
