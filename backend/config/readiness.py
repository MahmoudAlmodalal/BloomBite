"""Public readiness is a boolean. Never include origins, keys or DSNs in it."""

import re
from ipaddress import ip_address
from urllib.parse import urlsplit

from django.conf import settings

from apps.accounts.destinations import access_points
from apps.accounts.geocoding import validate_geocoder


def _deployment_host(value):
    name = value.lower().removesuffix(".")
    try:
        address = ip_address(name.removeprefix("[").removesuffix("]"))
    except ValueError:
        return (
            name != "localhost"
            and not name.endswith(".localhost")
            and not re.fullmatch(r"[\d.]+", name)
            and all(
                re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label)
                for label in name.split(".")
            )
        )
    return not (address.is_loopback or address.is_unspecified)


def _https_origin(value):
    try:
        parsed = urlsplit(value)
        return (
            parsed.scheme == "https"
            and bool(parsed.hostname)
            and _deployment_host(parsed.hostname)
            and parsed.port != 0
            and not parsed.username
            and not any(c in value for c in "*@?#\\")
            and not parsed.path
            and not any(c.isspace() for c in value)
        )
    except ValueError:
        return False


def _delivery_ready():
    try:
        access_points()
        validate_geocoder()
    except (ImportError, OSError, ValueError, TypeError, KeyError, AttributeError, RuntimeError):
        return False
    return True


def configured():
    if settings.DJANGO_ENV in ("development", "test"):
        return True
    origins = settings.CSRF_TRUSTED_ORIGINS
    return (
        settings.DJANGO_ENV in ("staging", "production")
        and not settings.DEBUG
        and len(settings.SECRET_KEY) >= 50
        and not settings.SECRET_KEY.startswith("django-insecure-")
        and settings.SESSION_COOKIE_SECURE
        and settings.CSRF_COOKIE_SECURE
        and bool(settings.ALLOWED_HOSTS)
        and all(map(_deployment_host, settings.ALLOWED_HOSTS))
        and bool(origins)
        and all(map(_https_origin, origins))
        and all(map(_https_origin, settings.CATALOG_CORS_ALLOWED_ORIGINS))
        and _https_origin(settings.CATALOG_MEDIA_ORIGIN)
        and not settings.PAYMENT_SANDBOX_APPROVED
        and _delivery_ready()
    )
