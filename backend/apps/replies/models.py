from uuid import uuid4

from django.conf import settings
from django.db import models


class ReviewReply(models.Model):
    """Single restaurant-attributed owner reply attached to a customer review."""

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    review = models.OneToOneField(
        "reviews.Review",
        on_delete=models.CASCADE,
        related_name="reply",
    )
    restaurant = models.ForeignKey(
        "catalog.Restaurant",
        on_delete=models.PROTECT,
        related_name="review_replies",
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="review_replies",
    )
    text = models.CharField(max_length=1000)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("created_at", "id")
        constraints = (
            models.CheckConstraint(
                condition=~models.Q(text=""),
                name="review_reply_text_not_empty",
            ),
        )
        indexes = (
            models.Index(
                fields=["restaurant", "-created_at"],
                name="reply_rest_created_idx",
            ),
        )

    def __str__(self):
        return f"ReviewReply({self.review_id}, {self.restaurant_id})"
