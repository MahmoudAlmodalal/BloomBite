from django.db import models

from .core import User

FAVORITE_TARGET_TYPES = (("restaurant", "Restaurant"), ("product", "Product"))


class Favorite(models.Model):
    owner = models.ForeignKey(User, on_delete=models.CASCADE, related_name="favorites")
    target_type = models.CharField(max_length=16, choices=FAVORITE_TARGET_TYPES)
    target_id = models.UUIDField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at", "-id")
        constraints = (
            models.UniqueConstraint(
                fields=["owner", "target_type", "target_id"],
                name="unique_account_favorite",
            ),
            models.CheckConstraint(
                condition=models.Q(target_type__in=("restaurant", "product")),
                name="valid_favorite_target_type",
            ),
        )
        indexes = (models.Index(fields=["owner", "created_at", "id"], name="favorite_owner_order"),)

    def __str__(self):
        return f"Favorite {self.target_type}:{self.target_id}"
