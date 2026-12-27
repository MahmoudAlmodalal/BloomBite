"""Reusable public eligibility checks for future banners, coupons and checkout quotes.

Only approved, active, non-paused versions qualify, and only when
``settings.PROMOTIONS_ENABLED`` is explicitly turned on after finance sign-off.
"""

from django.conf import settings
from django.db.models import Q
from django.utils import timezone

from apps.rollout.policy import enabled

from .models import Campaign, CampaignVersion

LIVE_STATUSES = (Campaign.Status.APPROVED, Campaign.Status.SUBMITTED)


def promotions_enabled():
    """Live promotions stay off until finance reconciliation explicitly enables them."""
    return settings.PROMOTIONS_ENABLED and enabled("promotions")


def live_campaigns(*, restaurant=None, item=None, at=None):
    """Approved campaigns whose active version is running and targets the given scope."""
    if not promotions_enabled():
        return Campaign.objects.none()
    at = at or timezone.now()
    campaigns = Campaign.objects.filter(
        status__in=LIVE_STATUSES,
        active_version__isnull=False,
        active_version__status=CampaignVersion.Status.APPROVED,
        active_version__active_from__lte=at,
        active_version__active_until__gt=at,
    )
    if restaurant is not None:
        restaurant_id = getattr(restaurant, "pk", restaurant)
        campaigns = campaigns.filter(
            Q(active_version__eligible_restaurants=restaurant_id)
            | Q(active_version__eligible_restaurants__isnull=True, restaurant_id=restaurant_id)
        )
    if item is not None:
        item_id = getattr(item, "pk", item)
        restaurant_id = None
        section = getattr(item, "section", None)
        if section is not None:
            restaurant_id = section.restaurant_id
        elif restaurant is not None:
            restaurant_id = getattr(restaurant, "pk", restaurant)
        campaigns = campaigns.filter(
            Q(active_version__eligible_items=item_id)
            | Q(active_version__eligible_items__isnull=True)
        )
        if restaurant_id is not None:
            campaigns = campaigns.filter(
                Q(active_version__eligible_restaurants=restaurant_id)
                | Q(
                    active_version__eligible_restaurants__isnull=True,
                    restaurant_id=restaurant_id,
                )
            )
    return campaigns.distinct()
