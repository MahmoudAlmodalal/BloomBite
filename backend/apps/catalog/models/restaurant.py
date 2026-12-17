from django.db import models

from ..validators.catalog import SLUG_PATTERN, validate_media_url, validate_slug
from .base import DescribedEntry


class Restaurant(DescribedEntry):
    slug = models.CharField(max_length=80, unique=True, validators=[validate_slug])
    suspended = models.BooleanField(default=False)
    cover_url = models.URLField(
        max_length=2048, blank=True, null=True, validators=[validate_media_url]
    )

    class Meta(DescribedEntry.Meta):
        db_table = "restaurants"
        constraints = [
            # Until first publication, the reserved slug has no public snapshot.
            models.CheckConstraint(
                condition=models.Q(
                    name_ar__regex=r"\S",
                    name_en__regex=r"\S",
                    description_ar__regex=r"\S",
                    description_en__regex=r"\S",
                )
                | models.Q(
                    is_visible=False, name_ar="", name_en="", description_ar="", description_en=""
                ),
                name="restaurant_complete_or_private",
            ),
            models.CheckConstraint(
                condition=models.Q(slug__regex=SLUG_PATTERN), name="restaurant_slug"
            ),
        ]
        indexes = [models.Index(fields=["is_visible", "sort_order", "id"])]


class RestaurantApplication(models.Model):
    """Private working copy. Only publication updates the public restaurant text."""

    restaurant = models.OneToOneField(
        Restaurant, on_delete=models.RESTRICT, primary_key=True, related_name="application"
    )
    state = models.CharField(max_length=12, default="draft")
    revision = models.PositiveBigIntegerField(default=1)
    pending_publication = models.BooleanField(default=False)
    name_ar = models.TextField(blank=True)
    name_en = models.TextField(blank=True)
    description_ar = models.TextField(blank=True)
    description_en = models.TextField(blank=True)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=32, blank=True)
    reviewer_id = models.BigIntegerField(null=True)
    reviewed_at = models.DateTimeField(null=True)
    reason = models.CharField(max_length=500, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(state__in=["draft", "submitted", "returned", "approved"]),
                name="restaurant_application_state",
            )
        ]

    def __str__(self):
        return f"Restaurant {self.restaurant_id}, revision {self.revision}"
