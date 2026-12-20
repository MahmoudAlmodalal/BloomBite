from uuid import uuid4

from django.conf import settings
from django.db import models


class ReviewPhoto(models.Model):
    """Moderated optional photo attached to a verified customer review."""

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    review = models.OneToOneField(
        "reviews.Review", on_delete=models.CASCADE, related_name="photo"
    )
    jpeg = models.BinaryField()
    status = models.CharField(
        max_length=16, choices=Status, default=Status.PENDING
    )
    moderated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="moderated_review_photos",
    )
    moderated_at = models.DateTimeField(null=True, blank=True)
    moderation_reason = models.CharField(max_length=500, blank=True, default="")
    revision = models.PositiveBigIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at", "-id")
        constraints = (
            models.CheckConstraint(
                condition=models.Q(status__in=("pending", "approved", "rejected")),
                name="review_photo_status_valid",
            ),
        )
        indexes = (
            models.Index(
                fields=["status", "created_at", "id"],
                name="review_photo_status_idx",
            ),
        )

    def __str__(self):
        return f"ReviewPhoto({self.review_id}, {self.status})"
