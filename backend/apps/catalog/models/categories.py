import uuid

from django.db import models

from ..validators.catalog import SLUG_PATTERN, validate_media_url, validate_slug, validate_text

TARGET_TYPES = (
    ("restaurant", "Restaurant"),
    ("product", "Product"),
)


class MarketplaceCategory(models.Model):
    """Platform-managed bilingual discovery category."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    slug = models.CharField(max_length=80, unique=True, validators=[validate_slug])
    name_ar = models.TextField(validators=[validate_text])
    name_en = models.TextField(validators=[validate_text])
    sort_order = models.PositiveIntegerField(default=0)
    image_url = models.URLField(
        max_length=2048, blank=True, null=True, validators=[validate_media_url]
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "marketplace_categories"
        ordering = ["sort_order", "id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(name_ar__regex=r"\S", name_en__regex=r"\S"),
                name="marketplace_category_nonempty_names",
            ),
            models.CheckConstraint(
                condition=models.Q(slug__regex=SLUG_PATTERN),
                name="marketplace_category_slug",
            ),
        ]
        indexes = [models.Index(fields=["sort_order", "id"])]

    def __str__(self):
        return self.name_en


class CategoryAssignment(models.Model):
    """Ordered assignment of a restaurant or published dish to a category."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    category = models.ForeignKey(
        MarketplaceCategory, on_delete=models.CASCADE, related_name="assignments"
    )
    target_type = models.CharField(max_length=16, choices=TARGET_TYPES)
    target_id = models.UUIDField()
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "marketplace_category_assignments"
        ordering = ["sort_order", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["category", "target_type", "target_id"],
                name="category_assignment_unique_target",
            ),
            models.CheckConstraint(
                condition=models.Q(target_type__in=["restaurant", "product"]),
                name="category_assignment_target_type",
            ),
        ]
        indexes = [models.Index(fields=["category", "sort_order", "id"])]

    def __str__(self):
        return f"{self.category_id}: {self.target_type}:{self.target_id}"
