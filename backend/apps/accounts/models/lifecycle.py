from django.db import models

from .core import ScopedRole


class Invitation(ScopedRole):
    revoked_at = models.DateTimeField(null=True)
    inviter = models.ForeignKey("accounts.Grant", on_delete=models.CASCADE)
    email = models.EmailField()
    role = models.CharField(max_length=20)
    restaurant = models.ForeignKey("catalog.Restaurant", null=True, on_delete=models.CASCADE)
    digest = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    accepted_at = models.DateTimeField(null=True)

    def __str__(self):
        return f"Invitation {self.pk} ({self.role})"


class OperatorEvent(models.Model):
    # Keep audit IDs even when a session or account is no longer available.
    restaurant_id = models.UUIDField(null=True)
    before = models.JSONField(default=dict)
    after = models.JSONField(default=dict)
    reason = models.CharField(max_length=500, blank=True, default="")
    operator_id = models.BigIntegerField(null=True)
    target_user_id = models.BigIntegerField(null=True)
    target_session_id = models.BigIntegerField(null=True)
    action = models.CharField(max_length=32)
    status = models.PositiveSmallIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.action} ({self.status})"
