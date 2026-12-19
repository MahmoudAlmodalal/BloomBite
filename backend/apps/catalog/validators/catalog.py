import re
from urllib.parse import urlsplit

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


def validate_dish_photo(value):
    validate_media_url(value)
    origin = settings.CATALOG_MEDIA_ORIGIN
    if (
        len(value) > 2048
        or urlsplit(origin).path
        or any(char in origin for char in "?#")
        or not value.startswith(origin + "/api/v1/photos/")
    ):
        raise ValidationError("Use the approved catalog photo origin.")


def validate_currency(value):
    if not re.fullmatch("[A-Z]{3}", value) or value not in settings.CATALOG_CURRENCIES:
        raise ValidationError("Unsupported catalog currency.")
