"""Public readiness is a boolean. Never include origins, keys or DSNs in it."""

from pathlib import Path
from urllib.parse import urlsplit

from django.conf import settings


def _https_origin(value):
    try:
        parsed = urlsplit(value)
        return (
            parsed.scheme == "https"
            and bool(parsed.hostname)
            and parsed.hostname not in ("localhost", "127.0.0.1", "::1")
            and parsed.port != 0
            and not parsed.username
            and not any(c in value for c in "*@?#\\")
            and not parsed.path
            and not any(c.isspace() for c in value)
        )
    except ValueError:
        return False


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
        and "*" not in settings.ALLOWED_HOSTS
        and bool(origins)
        and all(map(_https_origin, origins))
        and all(map(_https_origin, settings.CATALOG_CORS_ALLOWED_ORIGINS))
        and _https_origin(settings.CATALOG_MEDIA_ORIGIN)
        and not settings.PAYMENT_SANDBOX_APPROVED
        and Path(settings.DELIVERY_ACCESS_FILE).name != "sample_access.json"
    )
