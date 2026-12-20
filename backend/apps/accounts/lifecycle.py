import hashlib
from functools import wraps
from uuid import UUID

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.urls import path
from django.utils import timezone

from apps.catalog.models import Restaurant

from .audit import record
from .core import endpoint, error, require_scope, revoke_all
from .models import Grant, Invitation, LoginSession, OperatorEvent, User
from .models.core import FINANCE_PERMISSIONS
from .team import (
    cancel_invitations,
    issue_invitation,
    lock_ownership_for_departure,
    may_invite,
    serialize_assignment,
    serialize_membership,
)
from .validators import account_email


def _pk(value):
    return value if type(value) is int and 0 < value < 2**63 else None


def operator(view):
    """Keep operator mutations and their audit trail in one transaction."""

    @endpoint(access="auth")
    @wraps(view)
    @transaction.atomic
    def checked(request):
        event = OperatorEvent(
            operator_id=request.identity.pk,
            action=view.__name__,
            target_user_id=_pk(request.data.get("user_id")),
            target_session_id=_pk(request.data.get("session_id")),
        )
        denied = require_scope(request, "admin", legacy=True)
        response = view(request, event) if denied is None else denied
        event.status = response.status_code
        event.save()
        return response

    return checked


@operator
def invite(request, event):
    data = request.data
    email, role = account_email(data.get("email")), data.get("role")
    if set(data) - {"email", "role", "restaurant_id", "grant_id"}:
        return error("invalid")
    if not email or role not in ("platform", "restaurant", "driver"):
        return error("invalid")
    restaurant_id = data.get("restaurant_id")
    try:
        if role == "restaurant":
            restaurant_id = UUID(str(restaurant_id))
            if not Restaurant.objects.filter(pk=restaurant_id).exists():
                return error("invalid")
        elif restaurant_id is not None:
            return error("invalid")
    except ValueError:
        return error("invalid")

    member_role = "kitchen" if restaurant_id else ""
    event.restaurant_id = restaurant_id
    response = issue_invitation(
        request.login_session.grant, email, role, restaurant_id, member_role
    )
    if response.status_code == 200:
        event.after = {"role": role, "member_role": member_role}
    return response


def _join_identity(email, password):
    user = User.objects.select_for_update().filter(email=email).first()
    if not user:
        return User.objects.create_user(email, password, is_verified=True)
    # People whose only assignment ended cannot sign in to accept another one.
    # Require both their existing password and the new invitation, never reset it.
    if (
        user.is_active
        and user.is_verified
        and user.closed_at is None
        and not user.grants.filter(active=True).exists()
        and user.check_password(password)
    ):
        return user
    return None


def _accept(request, *, register):
    data = request.data
    token = data.get("token")
    if set(data) != ({"email", "password", "token"} if register else {"token"}):
        return error("invalid")
    if not isinstance(token, str) or not token.isascii() or len(token) != 43:
        return error("invalid")
    if register:
        email, password = account_email(data.get("email")), data.get("password")
        if not email or not isinstance(password, str) or not 8 <= len(password) <= 128:
            return error("invalid")
        try:
            validate_password(password, User(email=email))
        except ValidationError:
            return error("invalid_password")
    else:
        email = request.identity.email
    try:
        with transaction.atomic():
            invitation = (
                Invitation.objects.select_for_update()
                .select_related("inviter")
                .get(
                    digest=hashlib.sha256(token.encode()).hexdigest(),
                    email=email,
                    accepted_at__isnull=True,
                    revoked_at__isnull=True,
                    expires_at__gt=timezone.now(),
                    inviter__active=True,
                    inviter__user__is_active=True,
                    inviter__user__is_verified=True,
                    inviter__user__closed_at=None,
                )
            )
            if not may_invite(
                invitation.inviter,
                invitation.role,
                invitation.restaurant_id,
                invitation.member_role,
            ):
                return error("invalid")
            if register:
                user = _join_identity(email, password)
                if not user:
                    return error("invalid")
            else:
                user = User.objects.select_for_update().get(
                    pk=request.identity.pk,
                    email=email,
                    is_active=True,
                    is_verified=True,
                    closed_at=None,
                )
                if (
                    not LoginSession.objects.select_for_update()
                    .filter(
                        pk=request.login_session.pk, revoked_at=None, expires_at__gt=timezone.now()
                    )
                    .exists()
                ):
                    return error("unauthorized", 401)
            grant, created = Grant.objects.get_or_create(
                user=user,
                role=invitation.role,
                restaurant_id=invitation.restaurant_id,
                defaults={"member_role": invitation.member_role},
            )
            promotion = (
                not created
                and grant.active
                and grant.role == "restaurant"
                and invitation.member_role == "owner"
                and grant.member_role != "owner"
            )
            if not created and grant.active and not promotion:
                return error("already_member", 409)
            previous = (
                {"active": False}
                if created
                else {
                    "active": grant.active,
                    "member_role": grant.member_role,
                    "role": grant.role,
                }
            )
            if not register:
                # Conflict with closure/suspension transactions that cannot otherwise
                # see this new assignment in their REPEATABLE READ snapshot.
                serialize_assignment(email)
            if invitation.restaurant_id:
                serialize_membership(invitation.restaurant_id)
            reauthenticate = not register and (grant.role == "platform" or promotion)
            if not created:
                grant.revision += 1
                grant.active = True
                grant.can_manage = False
                grant.member_role = invitation.member_role
                grant.operations = grant.support = grant.finance = False
                for flag in FINANCE_PERMISSIONS:
                    setattr(grant, flag, False)
                grant.save(
                    update_fields=[
                        "revision",
                        "active",
                        "can_manage",
                        "member_role",
                        "operations",
                        "support",
                        "finance",
                        *FINANCE_PERMISSIONS,
                    ]
                )
            if register or reauthenticate:
                # Registration can also rejoin an existing grantless account. Even
                # sessions without a selected workspace must lose access on elevation.
                revoke_all(user)
            invitation.accepted_at = timezone.now()
            invitation.save(update_fields=["accepted_at"])
            if invitation.restaurant_id:
                Invitation.objects.filter(
                    email=email,
                    restaurant_id=invitation.restaurant_id,
                    accepted_at=None,
                    revoked_at=None,
                ).update(revoked_at=timezone.now())
            if register:
                # The invitation establishes this identity without signing it in.
                request.identity = user
            record(
                request,
                "accept_invite",
                restaurant_id=grant.restaurant_id,
                target_user_id=user.pk,
                before=previous,
                after={"role": grant.role, "member_role": grant.member_role, "active": True},
            )
    except (User.DoesNotExist, Invitation.DoesNotExist, IntegrityError):
        return error("invalid")
    return JsonResponse({"reauthenticate": True} if reauthenticate else {})


@endpoint()
def register_invite(request):
    return _accept(request, register=True)


@endpoint(access="auth")
def accept_invite(request):
    return _accept(request, register=False)


@operator
def sessions(request, event):
    if not event.target_user_id:
        return error("invalid")
    active = LoginSession.objects.filter(
        user_id=event.target_user_id, revoked_at__isnull=True, expires_at__gt=timezone.now()
    ).order_by("id")
    return JsonResponse(
        {"sessions": list(active.values("id", "native", "created_at", "expires_at", "grant_id"))}
    )


@operator
def revoke(request, event):
    session = LoginSession.objects.select_for_update().filter(pk=event.target_session_id).first()
    if not session:
        return error("invalid")
    event.target_user_id = session.user_id
    event.before = {"active": session.revoked_at is None and session.expires_at > timezone.now()}
    event.after = {"active": False}
    if not session.revoked_at:
        session.revoked_at = timezone.now()
        session.save(update_fields=["revoked_at"])
    return JsonResponse({})


@operator
def suspend(request, event):
    target = User.objects.select_for_update().filter(pk=event.target_user_id).first()
    if not target:
        return error("invalid")
    if target.is_active and not lock_ownership_for_departure(target):
        return error("last_owner", 409)
    event.before = {"active": target.is_active}
    event.after = {"active": False}
    target.is_active = False
    target.save(update_fields=["is_active"])
    cancel_invitations(target)
    revoke_all(target)
    return JsonResponse({})


urlpatterns = [
    path("staff/invite", invite),
    path("auth/invite/register", register_invite),
    path("auth/invite/accept", accept_invite),
    path("staff/sessions", sessions),
    path("staff/revoke", revoke),
    path("staff/suspend", suspend),
]
