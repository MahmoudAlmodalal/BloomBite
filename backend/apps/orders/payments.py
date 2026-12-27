"""Payment eligibility for a reviewed checkout and its eventual submission."""

from django.conf import settings

from apps.rollout.policy import enabled


def valid_payment_form(data, limits):
    """Staff actions require a single, nonempty value for each declared field."""
    fields = {*limits, "grant_id"}
    if set(data) - {"csrfmiddlewaretoken"} != fields:
        return False
    if hasattr(data, "getlist") and any(len(data.getlist(key)) != 1 for key in fields):
        return False
    return all(
        isinstance(data[key], str) and 1 <= len(data[key].strip()) <= limit
        for key, limit in limits.items()
    )


def available_payment_methods(currency, *, native, apple_pay_route=None):
    if not enabled("payments"):
        return []
    return provider_payment_methods(currency, native=native, apple_pay_route=apple_pay_route)


def provider_payment_methods(currency, *, native, apple_pay_route=None):
    """Rechecks and callbacks for existing attempts survive an intake pause."""
    methods = ["cash_on_delivery"] if settings.CASH_ON_DELIVERY_ENABLED else []

    # No live provider is integrated yet. Never accept an arbitrary provider name
    # (or enable the simulator outside the isolated test environment).
    if not (
        settings.DJANGO_ENV == "test"
        and settings.PAYMENT_PROVIDER == "simulator"
        and currency.strip()
        and settings.PAYMENT_CURRENCY == currency
        and settings.PAYMENT_CREDENTIALS.strip()
        and settings.PAYMENT_SANDBOX_APPROVED
    ):
        return methods

    methods.append("electronic")
    if (
        apple_pay_route == ("ios" if native else "web")
        and apple_pay_route in settings.APPLE_PAY_ROUTES
    ):
        methods.append("apple_pay")
    return methods
