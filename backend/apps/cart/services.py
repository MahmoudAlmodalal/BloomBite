"""Account cart snapshots and shared checkout pricing."""

from uuid import UUID

from django.conf import settings
from django.utils import timezone

from apps.accounts.models import LoginSession
from apps.catalog.selectors.restaurants import published_items
from apps.catalog.services.availability import availability
from apps.catalog.services.choices import calculate

from .models import Cart


class RepriceError(ValueError):
    """Typed repricing failure carrying a machine-readable reason code."""

    def __init__(self, reason="stock_changed"):
        super().__init__(reason)
        self.reason = reason


def require_active_customer(request):
    """Re-verify the active customer session in the caller's atomic transaction."""
    session = request.login_session
    active = LoginSession.objects.select_for_update().filter(
        pk=session.pk,
        user=request.identity,
        user__is_active=True,
        user__is_verified=True,
        user__closed_at=None,
        revoked_at=None,
        expires_at__gt=timezone.now(),
        grant_id=session.grant_id,
        grant__user=request.identity,
        grant__active=True,
        grant__role="customer",
    )
    return active.exists()


def lock_cart(request):
    """Read in the caller's atomic transaction. Empty accounts need no writes."""
    return Cart.objects.select_for_update().filter(owner=request.identity).first() or Cart(
        owner=request.identity
    )


def _id(value):
    if not isinstance(value, str) or str(UUID(value)) != value:
        raise ValueError
    return value


def reprice(lines):
    """Price published dishes in the current snapshot, preserving first-add order."""
    if not lines:
        return []
    restaurant_id = _id(lines[0].get("restaurant_id"))
    item_ids = {_id(line.get("item_id")) for line in lines}
    items = {
        str(item.id): item
        for item in published_items()
        .select_related("section__restaurant")
        .filter(section__restaurant_id=restaurant_id, pk__in=item_ids)
    }
    if items.keys() != item_ids:
        raise RepriceError("stock_changed")
    first = items[lines[0]["item_id"]]
    status = availability(first.section.restaurant)
    if not status["open"] or status["paused"]:
        raise RepriceError("restaurant_unavailable")
    if item_ids.intersection(status["sold_out"]):
        raise RepriceError("stock_changed")
    if first.currency not in settings.CATALOG_CURRENCIES:
        raise RepriceError("currency_changed")

    result = {}
    for line in lines:
        item = items[line["item_id"]]
        if line.get("restaurant_id") != restaurant_id:
            raise RepriceError("options_changed")
        if item.currency != first.currency:
            raise RepriceError("currency_changed")
        config = {"quantity": line.get("quantity"), "selections": line.get("selections")}
        try:
            amount = calculate(item, config)
        except ValueError as exc:
            raise RepriceError("options_changed") from exc
        picks = sorted((pick["group_id"], pick["choice_id"]) for pick in config["selections"])
        key = (line["item_id"], tuple(picks))
        if key in result:
            config["quantity"] += result[key]["quantity"]
            try:
                amount = calculate(item, config)
            except ValueError as exc:
                raise RepriceError("options_changed") from exc
        names = {(g["id"], c["id"]): c["name"] for g in item.groups for c in g["choices"]}
        result[key] = {
            "restaurant_id": restaurant_id,
            "restaurant_slug": item.section.restaurant.slug,
            "item_id": line["item_id"],
            "quantity": config["quantity"],
            "selections": [{"group_id": g, "choice_id": c} for g, c in picks],
            "name": {"en": item.name_en, "ar": item.name_ar},
            "choice_names": [names[pick] for pick in picks],
            "currency": item.currency,
            "amount": format(amount, ".2f"),
        }
    return list(result.values())
