from django.conf import settings
from django.db import models


class BootstrapAttempt(models.Model):
    operator = models.CharField(max_length=255)
    email = models.EmailField()
    principal = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)
    succeeded = models.BooleanField(default=False)

    class Meta:
        constraints = (
            models.UniqueConstraint(
                fields=["succeeded"],
                condition=models.Q(succeeded=True),
                name="one_platform_bootstrap",
            ),
        )

    def __str__(self):
        return f"Platform bootstrap attempt {self.pk}"


class PlatformFactor(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    ciphertext = models.BinaryField()
    pending_session = models.ForeignKey(
        "accounts.LoginSession", null=True, on_delete=models.SET_NULL
    )
    enrolled = models.BooleanField(default=False)
    last_step = models.BigIntegerField(default=-1)
    failures = models.PositiveSmallIntegerField(default=0)
    attempts_since = models.DateTimeField()

    def __str__(self):
        return f"Platform authenticator {self.pk}"
