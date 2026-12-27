from pathlib import Path

import environ
from django.core.exceptions import ImproperlyConfigured
from psycopg import IsolationLevel

BASE_DIR = Path(__file__).resolve().parent.parent
env = environ.Env()
env.read_env(BASE_DIR / ".env")

DJANGO_ENV = env("DJANGO_ENV", default="production")
SECRET_KEY = env("DJANGO_SECRET_KEY")
DEBUG = False
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS", default=["localhost", "127.0.0.1"])
CATALOG_CURRENCIES = env.list("CATALOG_CURRENCIES", default=["ILS"])
CATALOG_MEDIA_ORIGIN = env(
    "CATALOG_MEDIA_ORIGIN",
    default="https://localhost" if DJANGO_ENV in ("development", "test") else "",
)
DELIVERY_GEOCODER = env("DELIVERY_GEOCODER", default="apps.accounts.geocoding.local_search")
DELIVERY_PLACES_FILE = env("DELIVERY_PLACES_FILE", default="")
DELIVERY_ACCESS_FILE = env(
    "DELIVERY_ACCESS_FILE",
    default=str(BASE_DIR / "scripts" / "sample_access.json")
    if DJANGO_ENV in ("development", "test")
    else "",
)
CATALOG_CORS_ALLOWED_ORIGINS = env.list("CATALOG_CORS_ALLOWED_ORIGINS", default=[])
PLATFORM_DRIVERS_ENABLED = env.bool("PLATFORM_DRIVERS_ENABLED", default=False)
MERCHANT_DRIVERS_ENABLED = env.bool("MERCHANT_DRIVERS_ENABLED", default=False)
ORDER_ACCEPTANCE_TIMEOUT_SECONDS = env.int("ORDER_ACCEPTANCE_TIMEOUT_SECONDS", default=600)
CASH_ON_DELIVERY_ENABLED = env.bool(
    "CASH_ON_DELIVERY_ENABLED", default=DJANGO_ENV in ("development", "test")
)
PROMOTIONS_ENABLED = env.bool("PROMOTIONS_ENABLED", default=False)
PILOT_APPROVED = env.bool("PILOT_APPROVED", default=False)
PAYMENT_PROVIDER = env("PAYMENT_PROVIDER", default="")
PAYMENT_CURRENCY = env("PAYMENT_CURRENCY", default="")
PAYMENT_CREDENTIALS = env("PAYMENT_CREDENTIALS", default="")
PAYMENT_SANDBOX_APPROVED = env.bool("PAYMENT_SANDBOX_APPROVED", default=False)
APPLE_PAY_ROUTES = env.list("APPLE_PAY_ROUTES", default=[])
ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "django.contrib.auth",
    "rest_framework",
    "apps.catalog",
    "apps.accounts",
    "apps.delivery",
    "apps.cart",
    "apps.orders",
    "apps.finance",
    "apps.notifications",
    "apps.reviews",
    "apps.support",
    "apps.alerts",
    "apps.push",
    "apps.replies",
    "apps.reports",
    "apps.promotions",
    "apps.rollout",
]
DEFAULT_AUTO_FIELD = "django.db.models.AutoField"
AUTH_USER_MODEL = "accounts.User"
TEMPLATES = [{"BACKEND": "django.template.backends.django.DjangoTemplates", "APP_DIRS": True}]
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": f"django.contrib.auth.password_validation.{name}Validator"}
    for name in ("MinimumLength", "CommonPassword", "NumericPassword", "UserAttributeSimilarity")
]
SESSION_COOKIE_NAME = "bb_session"
DEPLOYED = DJANGO_ENV not in ("development", "test")
SECURE_SSL_REDIRECT = DEPLOYED
# Start with one hour on this host only. Extend after validating ingress and rollback.
SECURE_HSTS_SECONDS = env.int("DJANGO_HSTS_SECONDS", default=3600) if DEPLOYED else 0
SECURE_HSTS_INCLUDE_SUBDOMAINS = DEPLOYED and env.bool(
    "DJANGO_HSTS_INCLUDE_SUBDOMAINS", default=False
)
SECURE_HSTS_PRELOAD = DEPLOYED and env.bool("DJANGO_HSTS_PRELOAD", default=False)
if DEPLOYED and SECURE_HSTS_SECONDS < 1:
    raise ImproperlyConfigured("DJANGO_HSTS_SECONDS must be positive.")
if SECURE_HSTS_PRELOAD and (not SECURE_HSTS_INCLUDE_SUBDOMAINS or SECURE_HSTS_SECONDS < 31536000):
    raise ImproperlyConfigured("HSTS preload requires all subdomains and at least one year.")
SECURE_PROXY_SSL_HEADER = None
if DEPLOYED and env.bool("DJANGO_TRUST_PROXY_HTTPS", default=False):
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = DEPLOYED
SESSION_COOKIE_HTTPONLY = CSRF_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = CSRF_COOKIE_SAMESITE = "Lax"
CSRF_TRUSTED_ORIGINS = env.list("WEB_ORIGINS", default=[])
EMAIL_BACKEND = env("EMAIL_BACKEND", default="django.core.mail.backends.smtp.EmailBackend")
EMAIL_HOST = env("EMAIL_HOST", default="localhost")
EMAIL_PORT = env.int("EMAIL_PORT", default=587)
EMAIL_USE_TLS = env.bool("EMAIL_USE_TLS", default=True)
EMAIL_HOST_USER = env("EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = env("EMAIL_HOST_PASSWORD", default="")
DEFAULT_FROM_EMAIL = env("DEFAULT_FROM_EMAIL", default="accounts@localhost")
EMAIL_TIMEOUT = 10
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "apps.alerts.monitoring.CheckoutTelemetry",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]
APPEND_SLASH = False
STATIC_URL = "/static/"
USE_TZ = True
TIME_ZONE = "UTC"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": env("POSTGRES_DB"),
        "USER": env("POSTGRES_USER"),
        "PASSWORD": env("POSTGRES_PASSWORD"),
        "HOST": env("POSTGRES_HOST"),
        "PORT": env.int("POSTGRES_PORT", default=5432),
        # Prefetched sections and items must share the restaurant's snapshot.
        "OPTIONS": {"isolation_level": IsolationLevel.REPEATABLE_READ, "connect_timeout": 3},
    }
}
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "UNAUTHENTICATED_USER": None,
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "URL_FORMAT_OVERRIDE": None,
}
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "loggers": {"catalog": {"handlers": ["console"], "level": "INFO", "propagate": False}},
}
