"""Apply one approved retention decision without deleting the account or its history."""

from uuid import UUID

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.accounts.models import EmailChallenge, Grant, OperatorEvent, SavedAddress, User
from apps.cart.models import Cart
from apps.finance.ledger import is_payout_eligible
from apps.orders.models import SavedMethod
from apps.push.models import PushDevice, PushPreference
from apps.support.finance_models import SupportRefundRequest

ACTION = "minimize_closed_profile"


def _settled(order):
    # Keep unfamiliar payment paths, including electronic payments, for manual review.
    if order.payment_method != "cash_on_delivery" or order.payment_attempts.exists():
        return False
    if order.order_status in ("cancelled", "expired", "rejected"):
        return (
            order.payment_status == "uncollected"
            and order.delivery_status == "cancelled"
            and not order.ledger_entries.exists()
            and not order.cash_reimbursements.exists()
            and not getattr(getattr(order, "clearance", None), "disputed", False)
            and getattr(getattr(order, "trip", None), "status", "cancelled") == "cancelled"
        )
    if (
        order.order_status != "delivered"
        or order.delivery_status != "delivered"
        or getattr(getattr(order, "trip", None), "status", None) != "delivered"
        or order.payment_status not in ("paid", "refunded", "partially_refunded")
        or not is_payout_eligible(order)
    ):
        return False
    for entry in order.ledger_entries.all():
        for role, amount in (("restaurant", entry.restaurant), ("driver", entry.driver_amount)):
            if amount == 0:
                continue
            item = entry.batch_items.filter(active=True, beneficiary_type=role).first()
            if not item or item.amount != amount or item.batch.status != "approved":
                return False
            payout = getattr(item.batch, "payout", None)
            check = payout.checks.last() if payout else None
            if (
                not check
                or check.amount != payout.amount
                or payout.amount != item.batch.total_amount
            ):
                return False
    return True


def _check_holds(user):
    roles = set(user.grants.values_list("role", flat=True))
    if roles != {"customer"} or user.loginsession_set.filter(revoked_at=None).exists():
        raise CommandError("Account requires identity review.")
    cases = user.support_cases.select_for_update()
    if any(case.status != "closed" for case in cases):
        raise CommandError("Support case requires review.")
    refunds = SupportRefundRequest.objects.filter(
        Q(case__customer=user) | Q(order__customer=user)
    ).select_for_update()
    if any(refund.status not in ("completed", "rejected") for refund in refunds):
        raise CommandError("Refund requires review.")
    if any(not _settled(order) for order in user.orders.select_for_update()):
        raise CommandError("Order requires operations and finance review.")


def _minimize(user):
    SavedAddress.objects.filter(owner=user).delete()
    user.favorites.all().delete()
    Cart.objects.filter(owner=user).delete()
    SavedMethod.objects.filter(customer=user).delete()
    PushDevice.objects.filter(user=user).delete()
    PushPreference.objects.filter(user=user).delete()
    EmailChallenge.objects.filter(
        Q(user=user)
        | Q(email=user.email, purpose__in=("register", "recover"), user=None)
        | Q(purpose__startswith=f"email:{user.pk}:")
    ).delete()
    # The closure disclosure reserves this email. Preserve the FK and all ledger links.
    user.name = user.phone = ""
    user.photo = None
    user.language = User._meta.get_field("language").get_default()
    user.theme = User._meta.get_field("theme").get_default()
    user.set_unusable_password()
    user.save(update_fields=["name", "phone", "photo", "language", "theme", "password"])


class Command(BaseCommand):
    help = "Review one closed customer profile. Writes require --apply, operator and approval."

    def add_arguments(self, parser):
        parser.add_argument("--account-id", type=int, required=True)
        parser.add_argument("--retention-days", type=int, required=True)
        parser.add_argument("--operator-id", type=int)
        parser.add_argument("--approval", type=UUID, help="Opaque reference to a private decision")
        parser.add_argument("--apply", action="store_true")

    @transaction.atomic
    def handle(self, *, account_id, retention_days, operator_id, approval, apply, **options):
        if retention_days < 1:
            raise CommandError("Supply the approved positive retention period in days.")
        user = User.objects.select_for_update().filter(pk=account_id).first()
        if not user or user.is_active or not user.closed_at:
            raise CommandError("Expected an inactive, closed customer.")
        if (timezone.now() - user.closed_at).days < retention_days:
            raise CommandError("Retention period has not elapsed.")
        if OperatorEvent.objects.filter(action=ACTION, target_user_id=user.pk).exists():
            return "Profile already minimized."
        _check_holds(user)
        if not apply:
            return "Dry run passed. No records changed."
        if (
            not approval
            or not approval.int
            or not Grant.objects.filter(
                user_id=operator_id,
                user__is_active=True,
                user__closed_at=None,
                user__is_verified=True,
                role="platform",
                active=True,
                can_manage=True,
            ).exists()
        ):
            raise CommandError("Supply a platform administrator ID and an approval UUID.")
        _minimize(user)
        OperatorEvent.objects.create(
            operator_id=operator_id,
            target_user_id=user.pk,
            action=ACTION,
            status=200,
            reason=f"Approval {approval}, retention {retention_days} days",
        )
        return "Closed customer profile minimized."
