"""Driver-only cash reconciliation from confirmed handoffs."""

from collections import defaultdict
from decimal import Decimal

from .models import DeliveryProof, Trip, TripOffer


def driver_history(driver, day):
    proofs = (
        DeliveryProof.objects.filter(
            offer__driver=driver,
            offer__status=TripOffer.Status.COMPLETED,
            trip__status=Trip.Status.DELIVERED,
            created_at__date=day,
        )
        .order_by("-created_at", "-pk")
        .values_list("trip__order__reference", "created_at", "cash_collected", "currency")
    )
    trips = []
    totals = defaultdict(Decimal)
    for reference, completed_at, cash, currency in proofs:
        trips.append(
            {
                "reference": reference,
                "completed_at": completed_at.isoformat(),
                "cash_collected": format(cash, ".2f") if cash is not None else None,
                "currency": currency,
            }
        )
        if cash is not None:
            totals[currency] += cash
    return {
        "date": day.isoformat(),
        "trips": trips,
        "cash_totals": {code: format(total, ".2f") for code, total in totals.items()},
    }
