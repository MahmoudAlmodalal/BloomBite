from django.db import models

from ..validators.catalog import SLUG_PATTERN, validate_media_url, validate_slug
from .base import DescribedEntry


class Restaurant(DescribedEntry):
    slug = models.CharField(max_length=80, unique=True, validators=[validate_slug])
    cover_url = models.URLField(
        max_length=2048, blank=True, null=True, validators=[validate_media_url]
    )

    class Meta(DescribedEntry.Meta):
        db_table = "restaurants"
        constraints = [
            *DescribedEntry.Meta.constraints,
            models.CheckConstraint(
                condition=models.Q(slug__regex=SLUG_PATTERN), name="restaurant_slug"
            ),
        ]
        indexes = [models.Index(fields=["is_visible", "sort_order", "id"])]
