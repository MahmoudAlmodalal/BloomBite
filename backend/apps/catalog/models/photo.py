from uuid import uuid4

from django.db import models


class DishPhoto(models.Model):
    """A draft dish can have a UUID before its first publication."""

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    restaurant = models.ForeignKey("Restaurant", on_delete=models.CASCADE)
    item_id = models.UUIDField()
    jpeg = models.BinaryField()

    def __str__(self):
        return f"Photo {self.pk} for dish {self.item_id}"
