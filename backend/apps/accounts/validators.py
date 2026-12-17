from django.core.exceptions import ValidationError
from django.core.validators import validate_email


def account_email(value):
    if not isinstance(value, str):
        return None
    normalized = value.strip().lower()
    if len(normalized) > 254:
        return None
    try:
        validate_email(normalized)
    except ValidationError:
        return None
    return normalized
