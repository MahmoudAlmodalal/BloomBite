from django.db import models


class EmailChallenge(models.Model):
    """One active challenge and delivery budget per address and purpose."""

    email = models.EmailField()
    purpose = models.CharField(max_length=100)
    digest = models.CharField(max_length=64, blank=True)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    window_start = models.DateTimeField()
    sends = models.PositiveSmallIntegerField(default=0)
    pending_password = models.CharField(max_length=128, blank=True)
    pending_delivery = models.BinaryField(null=True)
    deliver_after = models.DateTimeField(null=True, db_index=True)
    # Bind recovery to the same principal even if a login email is reassigned.
    user = models.ForeignKey("accounts.User", on_delete=models.CASCADE, null=True)

    class Meta:
        constraints = (
            models.UniqueConstraint(fields=["email", "purpose"], name="unique_email_challenge"),
        )

    def __str__(self):
        return f"Challenge {self.pk}"
