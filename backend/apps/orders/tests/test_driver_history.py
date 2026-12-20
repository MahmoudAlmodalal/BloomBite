from datetime import datetime
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.orders.models import DeliveryProof, Trip, TripOffer
from apps.orders.tests import test_delivery_cases
from apps.orders.tests.test_delivery import deliver
from apps.orders.tests.test_expiry_and_console import _make_order
from apps.orders.tests.test_offers import driver

pytestmark = pytest.mark.django_db
dispatch = test_delivery_cases.dispatch
assigned = test_delivery_cases.assigned
ready = test_delivery_cases.ready
receipt = test_delivery_cases.receipt
picked_up = test_delivery_cases.picked_up
ops = test_delivery_cases.ops


def history(device, **query):
    rider, client = device
    response = client.get("/api/v1/delivery/driver", {"grant_id": rider.grant_id, **query})
    assert response.status_code == 200
    return response.json()["history"]


def test_only_driver_gets_one_private_record_after_retry(dispatch, assigned, picked_up):
    device, _ = assigned
    trip, _, _ = dispatch
    before = timezone.now()
    for _ in range(2):
        assert deliver(*assigned, picked_up, cash_collected="35.00").status_code == 200
    result = history(device)
    (row,) = result["trips"]
    assert before <= datetime.fromisoformat(row["completed_at"]) <= timezone.now()
    assert row == {
        "reference": trip.order.reference,
        "completed_at": row["completed_at"],
        "cash_collected": "35.00",
        "currency": "ILS",
    }
    assert result["cash_totals"] == {"ILS": "35.00"}
    other = driver(trip.order.restaurant, "other")
    assert history(other)["trips"] == []
    assert history(other)["cash_totals"] == {}
    assert (
        other[1].get("/api/v1/delivery/driver", {"grant_id": device[0].grant_id}).status_code == 403
    )


def test_prepaid_contributes_no_cash_and_history_is_scoped_to_utc_day(
    dispatch, assigned, ready, receipt
):
    trip, _, _ = dispatch
    trip.order.payment_method = "electronic"
    trip.order.payment_status = "paid"
    trip.order.save(update_fields=["payment_method", "payment_status"])
    assert test_delivery_cases.collect(*assigned, ready[2]).status_code == 200
    assert deliver(*assigned, receipt()["delivery_code"]).status_code == 200
    device, _ = assigned
    result = history(device)
    (row,) = result["trips"]
    assert row["cash_collected"] is None
    assert result["cash_totals"] == {}
    assert result["date"] == row["completed_at"][:10]
    assert history(device, history_date=result["date"]) == result
    assert history(device, history_date="2001-01-01") == {
        "date": "2001-01-01",
        "trips": [],
        "cash_totals": {},
    }
    rider, client = device
    for invalid in ("2026-02-30", "", ["2026-02-02", "2026-02-03"]):
        query = {"grant_id": rider.grant_id, "history_date": invalid}
        assert client.get("/api/v1/delivery/driver", query).status_code == 400


def test_cash_totals_sum_only_same_currency_handoffs(dispatch):
    order = dispatch[0].order
    device = driver(order.restaurant)
    rider = device[0]
    references = []
    for currency, amount in [("ILS", "12.30"), ("USD", "4.50"), ("ILS", "7.75")]:
        delivered = _make_order(
            order.customer,
            order.restaurant,
            order_status="delivered",
            delivery_status="delivered",
            payment_status="paid",
        )
        references.append(delivered.reference)
        trip = Trip.objects.create(order=delivered, status="delivered")
        offer = TripOffer.objects.create(
            trip=trip,
            driver=rider,
            grant_revision=rider.grant.revision,
            offered_by=order.customer,
            status="completed",
            expires_at=timezone.now(),
            ended_at=timezone.now(),
        )
        DeliveryProof.objects.create(
            trip=trip,
            offer=offer,
            cash_collected=Decimal(amount),
            currency=currency,
        )
    result = history(device)
    assert result["cash_totals"] == {"ILS": "20.05", "USD": "4.50"}
    assert [row["reference"] for row in result["trips"]] == references[::-1]


@pytest.mark.parametrize(
    "decision,amount",
    [
        ("cancel", None),
        ("fail", None),
        ("approve_cash", "0.00"),
        ("approve_cash", "30.25"),
    ],
)
def test_only_cash_confirmed_after_review_counts(
    assigned, picked_up, receipt, ops, decision, amount
):
    device, _ = assigned
    case_id = test_delivery_cases.report(
        *assigned, reason="cash_discrepancy", cash_offered=amount or "19.00"
    ).json()["case_id"]
    assert test_delivery_cases.resolve(ops, case_id, decision).status_code == 200
    assert history(device)["trips"] == []
    assert history(device)["cash_totals"] == {}
    if amount is not None:
        code = receipt()["delivery_code"]
        assert deliver(*assigned, code, cash_collected=amount).status_code == 200
        result = history(device)
        (row,) = result["trips"]
        assert row["cash_collected"] == amount
        assert result["cash_totals"] == {"ILS": amount}
