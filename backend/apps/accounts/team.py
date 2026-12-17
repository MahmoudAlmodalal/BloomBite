"""Scoped membership management and invitation authority."""

import hashlib
import secrets
from datetime import timedelta

from django.core.mail import send_mail
from django.db import transaction
from django.db.models import F, Q
from django.http import JsonResponse
from django.urls import path
from django.utils import timezone

from apps.catalog.models import Restaurant

from .audit import record
from .core import endpoint, error, require_scope
from .models import Grant, Invitation, LoginSession, User
from .validators import account_email


def active_members(restaurant_id):
    return Grant.objects.active_members().filter(restaurant_id=restaurant_id)


def serialize_membership(restaurant_id):
    # A write forces a concurrent REPEATABLE READ transaction with a stale
    # member list to retry. Locking an unchanged row alone does not.
    Restaurant.objects.filter(pk=restaurant_id).update(updated_at=timezone.now())


def lock_ownership_for_departure(user, restaurant_id=None):
    """Check one membership on removal, or all of them on account deactivation."""
    ownerships = user.grants.filter(role="restaurant", active=True, member_role="owner")
    if restaurant_id is not None:
        ownerships = ownerships.filter(restaurant_id=restaurant_id)
    restaurants = list(ownerships.order_by("restaurant_id").values_list("restaurant_id", flat=True))
    for pk in restaurants:
        if not active_members(pk).filter(member_role="owner").exclude(user=user).exists():
            return False
    for pk in restaurants:
        serialize_membership(pk)
    return True


def cancel_invitations(user):
    Invitation.objects.filter(
        Q(inviter__user=user) | Q(email=user.email), accepted_at=None, revoked_at=None
    ).update(revoked_at=timezone.now())


def serialize_assignment(email):
    # Share the same write with permission changes, suspension, and closure.
    # An unchanged SELECT FOR UPDATE row does not refresh a prior snapshot.
    User.objects.filter(email=email).update(last_login=F("last_login"))


def may_invite(grant, role, restaurant_id, member_role):
    if role in ("platform", "driver"):
        return (
            grant.role == "platform" and grant.can_manage and not restaurant_id and not member_role
        )
    if role != "restaurant" or not restaurant_id:
        return False
    if grant.role == "platform":
        if member_role == "owner":
            return grant.can_manage or grant.operations
        # Existing staff/invite grants unprivileged restaurant access.
        return grant.can_manage and member_role == "kitchen"
    return (
        grant.role == "restaurant"
        and grant.restaurant_id == restaurant_id
        and grant.member_role == "owner"
        and member_role in ("kitchen", "manager")
    )


def issue_invitation(grant, email, role, restaurant_id=None, member_role=""):
    if not may_invite(grant, role, restaurant_id, member_role):
        return error("forbidden", 403)
    email = account_email(email)
    if not email:
        return error("invalid")
    if restaurant_id:
        existing = active_members(restaurant_id).filter(user__email=email)
        if member_role == "owner":
            existing = existing.filter(member_role="owner")
        if existing.exists():
            return error("already_member", 409)
        serialize_membership(restaurant_id)
    elif role == "platform":
        serialize_assignment(email)
    token = secrets.token_urlsafe(32)
    invitation = Invitation.objects.create(
        inviter=grant,
        email=email,
        role=role,
        restaurant_id=restaurant_id,
        member_role=member_role,
        digest=hashlib.sha256(token.encode()).hexdigest(),
        expires_at=timezone.now() + timedelta(days=1),
    )
    try:
        delivered = send_mail(
            "BloomBite staff invitation",
            f"Use this invitation code in BloomBite within 24 hours to join as {member_role or role}:\n{token}",
            None,
            [email],
        )
    except OSError:
        delivered = False
    if not delivered:
        invitation.delete()
        return error("delivery_failed", 503)
    Invitation.objects.filter(
        inviter=grant,
        email=email,
        role=role,
        restaurant_id=restaurant_id,
        accepted_at=None,
        revoked_at=None,
    ).exclude(pk=invitation.pk).update(revoked_at=timezone.now())
    return JsonResponse({})


def invite_member(request, restaurant, email, member_role):
    response = issue_invitation(
        request.login_session.grant, email, "restaurant", restaurant.pk, member_role
    )
    record(
        request,
        "invite_member",
        restaurant_id=restaurant.pk,
        status=response.status_code,
        after={"member_role": member_role} if response.status_code == 200 else None,
    )
    return response


def invite_owner(request, restaurant, email):
    return invite_member(request, restaurant, email, "owner")


@endpoint(access="restaurant")
@transaction.atomic
def invite(request):
    denied = require_scope(request, "owner")
    if denied is not None:
        return denied
    if set(request.data) != {"grant_id", "email", "member_role"} or request.GET:
        return error("invalid")
    return invite_member(
        request,
        request.login_session.grant.restaurant,
        request.data["email"],
        request.data["member_role"],
    )


def _remove(request, restaurant, member_id, roles):
    if type(member_id) is not int or not 0 < member_id < 2**63:
        return error("invalid")
    member = active_members(restaurant.pk).filter(pk=member_id, member_role__in=roles).first()
    if not member:
        return error("forbidden", 403)
    if str(request.data.get("member_revision")) != str(member.revision):
        return error("stale_revision", 409)
    if member.member_role == "owner":
        if not lock_ownership_for_departure(member.user, restaurant.pk):
            return error("last_owner", 409)
    else:
        serialize_membership(restaurant.pk)
    member.active = False
    member.save(update_fields=["active"])
    now = timezone.now()
    LoginSession.objects.filter(grant=member, revoked_at=None).update(revoked_at=now)
    Invitation.objects.filter(inviter=member, accepted_at=None, revoked_at=None).update(
        revoked_at=now
    )
    Invitation.objects.filter(
        email=member.user.email,
        restaurant=restaurant,
        accepted_at=None,
        revoked_at=None,
    ).update(revoked_at=now)
    record(
        request,
        "remove_member",
        restaurant_id=restaurant.pk,
        target_user_id=member.user_id,
        before={"member_role": member.member_role, "active": True},
        after={"active": False},
    )
    return JsonResponse({})


def remove_owner(request, restaurant, member_id):
    return _remove(request, restaurant, member_id, ("owner",))


@endpoint(access="restaurant")
@transaction.atomic
def remove(request):
    denied = require_scope(request, "owner")
    if denied is not None:
        return denied
    if set(request.data) != {"grant_id", "member_id", "member_revision"} or request.GET:
        return error("invalid")
    return _remove(
        request,
        request.login_session.grant.restaurant,
        request.data["member_id"],
        ("manager", "kitchen"),
    )


@endpoint(method="GET", access="restaurant")
@transaction.atomic
def team(request):
    denied = require_scope(request, "owner")
    if denied is not None:
        return denied
    if set(request.GET) != {"grant_id"}:
        return error("invalid")
    members = active_members(request.login_session.grant.restaurant_id)
    return JsonResponse(
        {
            "members": list(
                members.order_by("id").values(
                    "id", "member_role", "revision", email=F("user__email")
                )
            )
        }
    )


urlpatterns = [
    path("workspace/team", team),
    path("workspace/team/invite", invite),
    path("workspace/team/remove", remove),
]
