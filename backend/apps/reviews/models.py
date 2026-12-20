from uuid import uuid4

from django.conf import settings
from django.db import models


class Review(models.Model):
    """Customer rating for a delivered order.

    Designed for forward extensions without schema churn on #106:
    - #107 publication: extend ``status``/moderation metadata; default is published.
    - #108 photos: attach media rows via FK to ``Review``.
    - #109 replies: attach restaurant/staff replies via FK or OneToOne to ``Review``.
    - #110 reports: attach abuse/dispute reports via FK to ``Review``.
    """

    class Status(models.TextChoices):
        PUBLISHED = "published", "Published"

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    order = models.OneToOneField(
        "orders.Order", on_delete=models.PROTECT, related_name="review"
    )
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="reviews"
    )
    restaurant = models.ForeignKey(
        "catalog.Restaurant", on_delete=models.PROTECT, related_name="reviews"
    )
    rating = models.PositiveSmallIntegerField()
    text = models.CharField(max_length=1000, blank=True, default="")
    status = models.CharField(max_length=16, choices=Status, default=Status.PUBLISHED)
    published_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at", "-id")
        constraints = (
            models.CheckConstraint(
                condition=models.Q(rating__gte=1, rating__lte=5),
                name="review_rating_range",
            ),
        )
        indexes = (
            models.Index(
                fields=["restaurant", "status", "-created_at", "-id"],
                name="review_rest_status_created_idx",
            ),
        )

    def __str__(self):
        return f"Review({self.order_id}, {self.rating}, {self.status})"


from .photo_models import ReviewPhoto  # noqa: F401
