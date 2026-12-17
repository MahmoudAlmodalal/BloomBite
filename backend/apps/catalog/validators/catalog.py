import re

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import RegexValidator, URLValidator

SLUG_PATTERN = r"^[a-z0-9]+(-[a-z0-9]+)*$"
validate_slug = RegexValidator(r"\A[a-z0-9]+(?:-[a-z0-9]+)*\Z", "Invalid restaurant slug.")
validate_text = RegexValidator(r"\S", "Text must contain a non-space character.")


def validate_media_url(value):
    URLValidator(schemes=["https"])(value)
    if not re.match(r"^https://[^/?#@\s]+(?:[/?#][^\s]*)?\Z", value):
        raise ValidationError("Expected an HTTPS URL without credentials.")


def validate_currency(value):
    if not re.fullmatch("[A-Z]{3}", value) or value not in settings.CATALOG_CURRENCIES:
        raise ValidationError("Unsupported catalog currency.")
