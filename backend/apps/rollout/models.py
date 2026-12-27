from django.db import models


class PilotRevision(models.Model):
    """Append-only approvals. The PK serializes concurrent updates to a revision."""

    revision = models.PositiveBigIntegerField(primary_key=True)
    actor_id = models.PositiveIntegerField()
    grant_id = models.PositiveIntegerField()
    changed_at = models.DateTimeField(auto_now_add=True)
    reason = models.CharField(max_length=200)
    orders = models.BooleanField(default=False)
    payments = models.BooleanField(default=False)
    promotions = models.BooleanField(default=False)
    dispatch = models.BooleanField(default=False)
    customers = models.JSONField(default=list)
    areas = models.JSONField(default=list)

    def __str__(self):
        return f"Pilot revision {self.revision}"
