from django.conf import settings
from django.db import models


class Cart(models.Model):
    owner = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, primary_key=True
    )
    revision = models.PositiveBigIntegerField(default=0)
    # Last validated meal. Retain it for review even after a product disappears.
    lines = models.JSONField(default=list)

    def __str__(self):
        return f"Cart({self.owner_id}, rev={self.revision})"


class CartMutation(models.Model):
    cart = models.ForeignKey(Cart, on_delete=models.CASCADE)
    mutation_id = models.CharField(max_length=128)
    fingerprint = models.CharField(max_length=64)

    class Meta:
        constraints = (
            models.UniqueConstraint(fields=["cart", "mutation_id"], name="unique_cart_mutation"),
        )

    def __str__(self):
        return f"CartMutation({self.cart_id}, {self.mutation_id})"
