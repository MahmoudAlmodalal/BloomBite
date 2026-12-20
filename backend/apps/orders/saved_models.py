from uuid import uuid4

from django.conf import settings
from django.db import models


class SavedMethod(models.Model):
    # A simulator customer has one test instrument. Its opaque ID is never reused.
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    customer = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    masked_reference = models.CharField(max_length=32)

    def __str__(self):
        return self.masked_reference
