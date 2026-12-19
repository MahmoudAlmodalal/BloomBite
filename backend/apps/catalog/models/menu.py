from django.db import models

from .restaurant import Restaurant


class MenuDraft(models.Model):
    """Private working copy, independent of published sections and items."""

    restaurant = models.OneToOneField(Restaurant, primary_key=True, on_delete=models.RESTRICT)
    revision = models.PositiveBigIntegerField(default=1)
    sections = models.JSONField(default=list)

    def __str__(self):
        return f"Restaurant {self.restaurant_id}, menu revision {self.revision}"
