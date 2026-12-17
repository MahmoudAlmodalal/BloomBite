from django.db import models

from .base import CatalogEntry
from .restaurant import Restaurant


class MenuSection(CatalogEntry):
    restaurant = models.ForeignKey(Restaurant, on_delete=models.RESTRICT, related_name="sections")

    class Meta(CatalogEntry.Meta):
        db_table = "menu_sections"
        indexes = [models.Index(fields=["restaurant", "is_visible", "sort_order", "id"])]
