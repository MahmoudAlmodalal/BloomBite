import uuid

from django.db import models

from ..validators.catalog import validate_text


class CatalogEntry(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name_ar = models.TextField(validators=[validate_text])
    name_en = models.TextField(validators=[validate_text])
    is_visible = models.BooleanField(default=False)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True
        ordering = ["sort_order", "id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(name_ar__regex=r"\S", name_en__regex=r"\S"),
                name="%(class)s_nonempty_names",
            )
        ]

    def __str__(self):
        return self.name_en


class DescribedEntry(CatalogEntry):
    description_ar = models.TextField(validators=[validate_text])
    description_en = models.TextField(validators=[validate_text])

    class Meta(CatalogEntry.Meta):
        abstract = True
        constraints = [
            *CatalogEntry.Meta.constraints,
            models.CheckConstraint(
                condition=models.Q(description_ar__regex=r"\S", description_en__regex=r"\S"),
                name="%(class)s_nonempty_descriptions",
            ),
        ]
