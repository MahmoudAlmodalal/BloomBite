import uuid

from django.db import models


class HomePlacement(models.Model):
    """Curated home screen placement pointing to a restaurant or menu item."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    target_type = models.CharField(max_length=16)
    target_id = models.UUIDField()
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "home_placements"
        ordering = ["sort_order", "id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(target_type__in=["restaurant", "product"]),
                name="placement_target_type",
            ),
            models.UniqueConstraint(
                fields=["target_type", "target_id"],
                name="placement_unique_target",
            ),
        ]
        indexes = [models.Index(fields=["sort_order", "id"])]

    def __str__(self):
        return f"{self.target_type}:{self.target_id} ({self.sort_order})"
