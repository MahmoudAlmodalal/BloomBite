from django.db import models


class SoldOut(models.Model):
    """The kitchen's current hold survives replacement of published dish details."""

    item = models.OneToOneField("MenuItem", on_delete=models.CASCADE, primary_key=True)

    def __str__(self):
        return f"Sold out: {self.item_id}"


class ServiceHours(models.Model):
    restaurant = models.OneToOneField("Restaurant", on_delete=models.CASCADE, primary_key=True)
    timezone = models.CharField(max_length=100)
    weekly = models.JSONField()
    exceptions = models.JSONField(default=dict)
    revision = models.PositiveBigIntegerField(default=1)

    def __str__(self):
        return f"Hours for {self.restaurant_id} in {self.timezone}"


class OrderingPause(models.Model):
    restaurant = models.OneToOneField("Restaurant", on_delete=models.CASCADE, primary_key=True)

    def __str__(self):
        return f"Paused: {self.restaurant_id}"
