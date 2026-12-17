from django.db import models


class Invitation(models.Model):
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
    operator_id = models.BigIntegerField(null=True)
    target_user_id = models.BigIntegerField(null=True)
    target_session_id = models.BigIntegerField(null=True)
    action = models.CharField(max_length=32)
    status = models.PositiveSmallIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.action} ({self.status})"
