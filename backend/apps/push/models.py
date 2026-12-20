from uuid import uuid4

from django.conf import settings
from django.db import models
from django.utils import timezone


class PushPreference(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="push_preference",
    )
    operational_enabled = models.BooleanField(default=True)
    promotional_enabled = models.BooleanField(default=False)
    promotional_opted_in_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = (
            models.CheckConstraint(
                condition=models.Q(promotional_enabled=False)
                | models.Q(promotional_opted_in_at__isnull=False),
                name="push_pref_promo_optin_ts",
            ),
        )

    def __str__(self):
        return f"PushPreference(user={self.user_id})"


class PushDevice(models.Model):
    PLATFORM_WEB = "web"
    PLATFORM_ANDROID = "android"
    PLATFORM_IOS = "ios"
    PLATFORM_CHOICES = (
        (PLATFORM_WEB, "Web"),
        (PLATFORM_ANDROID, "Android"),
        (PLATFORM_IOS, "iOS"),
    )

    PERMISSION_DEFAULT = "default"
    PERMISSION_GRANTED = "granted"
    PERMISSION_DENIED = "denied"
    PERMISSION_CHOICES = (
        (PERMISSION_DEFAULT, "Default"),
        (PERMISSION_GRANTED, "Granted"),
        (PERMISSION_DENIED, "Denied"),
    )

    LOCALE_CHOICES = (("ar", "Arabic"), ("en", "English"))

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="push_devices",
    )
    session = models.ForeignKey(
        "accounts.LoginSession",
        on_delete=models.CASCADE,
        related_name="push_devices",
    )
    token_digest = models.CharField(max_length=64, unique=True)
    platform = models.CharField(max_length=16, choices=PLATFORM_CHOICES, default=PLATFORM_WEB)
    permission_state = models.CharField(
        max_length=16,
        choices=PERMISSION_CHOICES,
        default=PERMISSION_DEFAULT,
    )
    locale = models.CharField(max_length=2, choices=LOCALE_CHOICES, default="ar")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = (
            models.CheckConstraint(
                condition=models.Q(platform__in=("web", "android", "ios")),
                name="push_device_valid_platform",
            ),
            models.CheckConstraint(
                condition=models.Q(permission_state__in=("default", "granted", "denied")),
                name="push_device_valid_permission",
            ),
            models.CheckConstraint(
                condition=models.Q(locale__in=("ar", "en")),
                name="push_device_valid_locale",
            ),
        )
        indexes = (
            models.Index(fields=["user", "permission_state"], name="push_device_user_perm_idx"),
            models.Index(fields=["session"], name="push_device_session_idx"),
        )

    def __str__(self):
        return f"PushDevice({self.platform}, user={self.user_id})"


class PushDelivery(models.Model):
    CATEGORY_OPERATIONAL = "operational"
    CATEGORY_PROMOTIONAL = "promotional"
    CATEGORY_CHOICES = (
        (CATEGORY_OPERATIONAL, "Operational"),
        (CATEGORY_PROMOTIONAL, "Promotional"),
    )

    CHANNEL_TEST = "test"
    CHANNEL_CHOICES = ((CHANNEL_TEST, "Test"),)

    STATUS_PENDING = "pending"
    STATUS_SENT = "sent"
    STATUS_FAILED = "failed"
    STATUS_CANCELLED = "cancelled"
    STATUS_CHOICES = (
        (STATUS_PENDING, "Pending"),
        (STATUS_SENT, "Sent"),
        (STATUS_FAILED, "Failed"),
        (STATUS_CANCELLED, "Cancelled"),
    )

    LOCALE_CHOICES = (("ar", "Arabic"), ("en", "English"))

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    inbox_entry = models.ForeignKey(
        "notifications.InboxEntry",
        on_delete=models.CASCADE,
        related_name="push_deliveries",
    )
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="push_deliveries",
    )
    device = models.ForeignKey(
        PushDevice,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="deliveries",
    )
    session = models.ForeignKey(
        "accounts.LoginSession",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="push_deliveries",
    )
    token_digest = models.CharField(max_length=64)
    dedupe_key = models.CharField(max_length=200, unique=True)
    category = models.CharField(max_length=16, choices=CATEGORY_CHOICES)
    channel = models.CharField(max_length=16, choices=CHANNEL_CHOICES, default=CHANNEL_TEST)
    locale = models.CharField(max_length=2, choices=LOCALE_CHOICES, default="ar")
    title = models.CharField(max_length=120)
    body = models.CharField(max_length=240)
    status = models.CharField(max_length=16, choices=STATUS_CHOICES, default=STATUS_PENDING)
    attempts = models.PositiveIntegerField(default=0)
    next_attempt_at = models.DateTimeField(default=timezone.now)
    last_error = models.CharField(max_length=128, blank=True, default="")
    provider_message_id = models.CharField(max_length=128, blank=True, default="")
    sent_at = models.DateTimeField(null=True, blank=True)
    opened_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = (
            models.CheckConstraint(
                condition=models.Q(category__in=("operational", "promotional")),
                name="push_delivery_valid_category",
            ),
            models.CheckConstraint(
                condition=models.Q(channel__in=("test",)),
                name="push_delivery_valid_channel",
            ),
            models.CheckConstraint(
                condition=models.Q(status__in=("pending", "sent", "failed", "cancelled")),
                name="push_delivery_valid_status",
            ),
            models.CheckConstraint(
                condition=models.Q(locale__in=("ar", "en")),
                name="push_delivery_valid_locale",
            ),
        )
        indexes = (
            models.Index(
                fields=["status", "next_attempt_at", "created_at"],
                name="push_delivery_due_idx",
            ),
            models.Index(fields=["recipient", "status"], name="push_delivery_recip_idx"),
            models.Index(fields=["session", "status"], name="push_delivery_session_idx"),
            models.Index(fields=["token_digest", "status"], name="push_delivery_token_idx"),
        )

    def __str__(self):
        return f"PushDelivery({self.category}, {self.status})"
