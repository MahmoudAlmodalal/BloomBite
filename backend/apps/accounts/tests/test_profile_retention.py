from datetime import timedelta
from io import StringIO
from uuid import uuid4

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.utils import timezone

from apps.cart.models import Cart
from apps.catalog.models import Restaurant
from apps.finance.ledger import OrderClearance
from apps.finance.tests import test_100 as payouts
from apps.orders.models import Order
from apps.push.models import PushPreference
from apps.support.models import SupportCase

from ..models import EmailChallenge, OperatorEvent, SavedAddress, User

seeded = payouts.seeded
team = payouts.team


@pytest.fixture
def closed(db):
    user = User.objects.create_user(
        "former@example.test",
        name="Pat",
        phone="123",
        photo=b"private",
        is_verified=True,
        is_active=False,
        closed_at=timezone.now() - timedelta(days=10),
        language="en",
        theme="dark",
    )
    user.grants.create(role="customer")
    SavedAddress.objects.create(owner=user, name="Home", address="Street", latitude=1, longitude=2)
    Cart.objects.create(owner=user)
    PushPreference.objects.create(user=user)
    EmailChallenge.objects.create(
        email="replacement@example.test",
        purpose=f"email:{user.pk}:2",
        window_start=timezone.now(),
        expires_at=timezone.now(),
    )
    return user


@pytest.fixture
def approval(db):
    operator = User.objects.create_user("admin@example.test", is_verified=True)
    operator.grants.create(role="platform", can_manage=True)
    return {"operator_id": operator.pk, "approval": uuid4(), "apply": True}


def run(user, days=5, **kwargs):
    return call_command(
        "minimize_closed_profile",
        account_id=user.pk,
        retention_days=days,
        stdout=StringIO(),
        **kwargs,
    )


def test_retention_requires_explicit_authority_and_elapsed_time(closed, approval):
    assert "Dry run" in run(closed)
    for args in [
        {"apply": True},
        {**approval, "operator_id": closed.pk},
        {**approval, "days": 11},
        {**approval, "days": 0},
    ]:
        with pytest.raises(CommandError):
            run(closed, **args)
    closed.refresh_from_db()
    assert closed.name == "Pat"
    assert SavedAddress.objects.filter(owner=closed).exists()
    assert not OperatorEvent.objects.exists()
    closed.is_active = True
    closed.save()
    with pytest.raises(CommandError):
        run(closed, **approval)


def test_non_customer_identity_preserved(closed, approval):
    closed.grants.create(role="driver", active=False)
    with pytest.raises(CommandError, match="identity review"):
        run(closed, **approval)


def test_minimization_is_scoped_and_idempotent(closed, approval):
    admin_cart = Cart.objects.create(owner_id=approval["operator_id"])
    assert "minimized" in run(closed, **approval)
    assert "already" in run(closed, **approval)
    closed.refresh_from_db()
    assert not closed.is_active and closed.closed_at
    assert closed.email == "former@example.test"
    assert closed.name == closed.phone == ""
    assert closed.photo is None and not closed.has_usable_password()
    assert (closed.language, closed.theme) == ("ar", "light")
    assert not SavedAddress.objects.filter(owner=closed).exists()
    assert not EmailChallenge.objects.filter(purpose=f"email:{closed.pk}:2").exists()
    assert not PushPreference.objects.filter(user=closed).exists()
    assert Cart.objects.get() == admin_cart
    event = OperatorEvent.objects.get(target_user_id=closed.pk)
    assert event.operator_id == approval["operator_id"]
    assert str(approval["approval"]) in event.reason
    assert closed.email not in event.reason


def test_failed_audit_rolls_back_all_changes(closed, approval, monkeypatch):
    def unavailable(**kwargs):
        raise RuntimeError("audit unavailable")

    monkeypatch.setattr(OperatorEvent.objects, "create", unavailable)
    with pytest.raises(RuntimeError, match="audit unavailable"):
        run(closed, **approval)
    closed.refresh_from_db()
    assert closed.name == "Pat"
    assert SavedAddress.objects.filter(owner=closed).exists()
    assert PushPreference.objects.filter(user=closed).exists()


def test_holds_preserve_support_and_order_history(closed, approval):
    order = Order.objects.create(
        customer=closed,
        restaurant=Restaurant.objects.create(slug="cafe"),
        payment_method="cash_on_delivery",
        order_status="accepted",
        delivery_status="pending",
        payment_status="uncollected",
        subtotal=1,
        fee=0,
        discount=0,
        total=1,
        minimum_subtotal=0,
        currency="ILS",
    )
    with pytest.raises(CommandError, match="Order requires"):
        run(closed, **approval)
    order.order_status = order.delivery_status = "cancelled"
    order.save()
    case = SupportCase.objects.create(order=order, customer=closed)
    with pytest.raises(CommandError, match="Support case"):
        run(closed, **approval)
    case.status = "closed"
    case.save()
    clearance = OrderClearance.objects.create(order=order, disputed=True)
    with pytest.raises(CommandError, match="Order requires"):
        run(closed, **approval)
    clearance.disputed = False
    clearance.save()
    run(closed, **approval)
    assert Order.objects.get(customer=closed).pk == order.pk
    assert OrderClearance.objects.filter(order=order).exists()
    assert SupportCase.objects.get(customer=closed).status == "closed"


@pytest.mark.django_db
def test_profile_cleanup_requires_reconciliation_and_preserves_ledger(
    settings, seeded, team, approval
):
    reference = payouts._sale(settings, seeded, team)
    order = Order.objects.get(reference=reference)
    customer = order.customer
    customer.closed_at = timezone.now() - timedelta(days=10)
    customer.is_active = False
    customer.save()
    customer.loginsession_set.update(revoked_at=timezone.now())
    ledger = list(order.ledger_entries.values())
    with pytest.raises(CommandError, match="Order requires"):
        run(customer, **approval)
    batch = payouts._prepare(seeded, team)
    payouts._approve(team, batch)
    record = payouts._record(batch)
    assert payouts._post(team["payout_record"], record).status_code == 201
    with pytest.raises(CommandError, match="Order requires"):
        run(customer, **approval)
    check = {**record, "action": "reconcile", "amount": "90.00", "evidence": "statement"}
    assert payouts._post(team["payout_reconcile"], check).status_code == 200
    assert "minimized" in run(customer, **approval)
    assert list(order.ledger_entries.values()) == ledger
