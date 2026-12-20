"""Payment eligibility for a reviewed checkout and its eventual submission."""

from django.conf import settings


def available_payment_methods(currency, *, native, apple_pay_route=None):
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
