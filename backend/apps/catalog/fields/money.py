from django.core.exceptions import ValidationError
from django.db import models


class AmountField(models.DecimalField):
    """Reject excess precision before PostgreSQL can round a NUMERIC value."""

    def get_prep_value(self, value):
        if isinstance(value, float):
            raise ValidationError("Use an exact decimal amount.")
        amount = super().get_prep_value(value)
        self.run_validators(amount)
        return amount
