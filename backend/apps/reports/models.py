from uuid import uuid4

from django.conf import settings
from django.db import models

REPORT_REASONS = (
    "spam",
    "harassment",
    "off_topic",
    "personal_info",
    "inappropriate",
    "other",
)
REPORT_STATUSES = ("open", "resolved")
REPORT_RESOLUTIONS = ("retained", "hidden")


class ReviewReport(models.Model):
    class Reason(models.TextChoices):
        SPAM = "spam", "Spam or promotional"
        HARASSMENT = "harassment", "Harassment or abuse"
        OFF_TOPIC = "off_topic", "Off-topic"
        PERSONAL_INFO = "personal_info", "Personal information"
        INAPPROPRIATE = "inappropriate", "Inappropriate content"
        OTHER = "other", "Other"

    class Status(models.TextChoices):
        OPEN = "open", "Open"
        RESOLVED = "resolved", "Resolved"

    class Resolution(models.TextChoices):
        RETAINED = "retained", "Retained"
        HIDDEN = "hidden", "Hidden"

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    review = models.ForeignKey(
        "reviews.Review", on_delete=models.PROTECT, related_name="reports"
    )
    reporter = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="review_reports",
    )
    reason = models.CharField(max_length=32, choices=Reason)
    details = models.CharField(max_length=500, blank=True, default="")
    status = models.CharField(max_length=16, choices=Status, default=Status.OPEN)
    resolution = models.CharField(
        max_length=16, choices=Resolution, blank=True, default=""
    )
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="resolved_review_reports",
    )
    resolved_at = models.DateTimeField(null=True, blank=True)
    rationale = models.CharField(max_length=500, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at", "-id")
        constraints = (
            models.CheckConstraint(
                condition=models.Q(reason__in=REPORT_REASONS),
                name="review_report_reason_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(status__in=REPORT_STATUSES),
                name="review_report_status_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(resolution__in=("", *REPORT_RESOLUTIONS)),
                name="review_report_resolution_valid",
            ),
            models.CheckConstraint(
                condition=(
                    models.Q(
                        status="open",
                        resolution="",
                        resolved_by__isnull=True,
                        resolved_at__isnull=True,
                    )
                    | (
                        ~models.Q(rationale="")
                        & models.Q(
                            status="resolved",
                            resolution__in=REPORT_RESOLUTIONS,
                            resolved_by__isnull=False,
                            resolved_at__isnull=False,
                        )
                    )
                ),
                name="review_report_resolution_state",
            ),
            models.UniqueConstraint(
                fields=["review", "reporter"],
                condition=models.Q(reporter__isnull=False, status="open"),
                name="review_report_unique_open_reporter",
            ),
        )
        indexes = (
            models.Index(
                fields=["status", "-created_at", "-id"],
                name="report_status_created_idx",
            ),
            models.Index(
                fields=["review", "status"],
                name="report_review_status_idx",
            ),
        )

    def __str__(self):
        return f"ReviewReport({self.review_id}, {self.reason}, {self.status})"


class ModerationDecision(models.Model):
    class Decision(models.TextChoices):
        RETAINED = "retained", "Retained"
        HIDDEN = "hidden", "Hidden"

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    review = models.ForeignKey(
        "reviews.Review", on_delete=models.PROTECT, related_name="moderation_decisions"
    )
    report = models.ForeignKey(
        ReviewReport, on_delete=models.PROTECT, related_name="decisions"
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="review_moderation_decisions",
    )
    decision = models.CharField(max_length=16, choices=Decision)
    previous_status = models.CharField(max_length=16)
    resulting_status = models.CharField(max_length=16)
    rationale = models.CharField(max_length=500)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at", "-id")
        constraints = (
            models.CheckConstraint(
                condition=models.Q(decision__in=REPORT_RESOLUTIONS),
                name="report_decision_valid",
            ),
            models.CheckConstraint(
                condition=~models.Q(rationale=""),
                name="report_decision_rationale_nonempty",
            ),
        )
        indexes = (
            models.Index(
                fields=["review", "-created_at", "-id"],
                name="mod_dec_review_created_idx",
            ),
        )

    def __str__(self):
        return f"ModerationDecision({self.review_id}, {self.decision})"
