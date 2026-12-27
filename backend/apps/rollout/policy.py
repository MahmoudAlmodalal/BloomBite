from django.conf import settings

from .models import PilotRevision


def current():
    return PilotRevision.objects.last() or PilotRevision(revision=0)


def unrestricted_local():
    return settings.DJANGO_ENV in ("development", "test") and not settings.PILOT_APPROVED


def enabled(capability):
    return unrestricted_local() or (settings.PILOT_APPROVED and getattr(current(), capability))


def area_for(option):
    return {
        "restaurant_id": str(option.zone.restaurant_id),
        "zone_id": option.zone_id,
        "revision": option.zone.revision,
        "mode": option.mode,
    }


def serves_area(option, customer=None, *, policy=None):
    """Public coverage previews the area. Saved addresses also require admission."""
    if option is None:
        return False
    if unrestricted_local():
        return True
    if not settings.PILOT_APPROVED:
        return False
    if policy is None:
        policy = current()
    return (
        policy.orders
        and (customer is None or customer.pk in policy.customers)
        and area_for(option) in policy.areas
    )


def may_order(option, customer):
    return customer is not None and serves_area(option, customer)
