import hashlib
import secrets
from datetime import timedelta
from functools import wraps
from uuid import UUID

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.urls import path
from django.utils import timezone

from apps.catalog.models import Restaurant

from .core import endpoint, error, revoke_all
from .models import Grant, Invitation, LoginSession, OperatorEvent, User


def _pk(value):
    return value if type(value) is int and 0 < value < 2**63 else None


def operator(view):
    """Keep operator mutations and their audit trail in one transaction."""

    @endpoint(access="auth")
    @wraps(view)
    @transaction.atomic
    def checked(request):
        session = request.login_session
        grant = session.grant
        event = OperatorEvent(
            operator_id=request.identity.pk,
            action=view.__name__,
            target_user_id=_pk(request.data.get("user_id")),
            target_session_id=_pk(request.data.get("session_id")),
        )
        if grant and grant.role == "platform" and session.mfa_verified and grant.can_manage:
            response = view(request, event)
        else:
            response = error("forbidden", 403)
        event.status = response.status_code
        event.save()
        return response

    return checked


@operator
def invite(request, event):
    data = request.data
    email, role = data.get("email"), data.get("role")
    if set(data) - {"email", "role", "restaurant_id"}:
        return error("invalid")
    if not isinstance(email, str) or role not in ("platform", "restaurant", "driver"):
        return error("invalid")
    email = email.strip().lower()
    restaurant_id = data.get("restaurant_id")
    try:
        validate_email(email)
        if len(email) > 254:
            return error("invalid")
        if role == "restaurant":
            restaurant_id = UUID(str(restaurant_id))
            if not Restaurant.objects.filter(pk=restaurant_id).exists():
                return error("invalid")
        elif restaurant_id is not None:
            return error("invalid")
    except (ValidationError, ValueError):
        return error("invalid")

    token = secrets.token_urlsafe(32)
    invitation = Invitation.objects.create(
        inviter=request.login_session.grant,
        email=email,
        role=role,
        restaurant_id=restaurant_id,
        digest=hashlib.sha256(token.encode()).hexdigest(),
        expires_at=timezone.now() + timedelta(days=1),
    )
    try:
        delivered = send_mail(
            "BloomBite staff invitation",
            f"Use this invitation code in BloomBite within 24 hours to join as {role}:\n{token}",
            None,
            [email],
        )
    except OSError:
        delivered = False
    if not delivered:
        invitation.delete()
        return error("delivery_failed", 503)
    return JsonResponse({})


def _accept(request, *, register):
    data = request.data
    token = data.get("token")
    if set(data) != ({"email", "password", "token"} if register else {"token"}):
        return error("invalid")
    if not isinstance(token, str) or not token.isascii() or len(token) != 43:
        return error("invalid")
    if register:
        email, password = data.get("email"), data.get("password")
        if (
            not isinstance(email, str)
            or not isinstance(password, str)
            or not 8 <= len(password) <= 128
        ):
            return error("invalid")
        email = email.strip().lower()
        try:
            validate_password(password, User(email=email))
        except ValidationError:
            return error("invalid_password")
    else:
        email = request.identity.email
    try:
        with transaction.atomic():
            invitation = Invitation.objects.select_for_update().get(
                digest=hashlib.sha256(token.encode()).hexdigest(),
                email=email,
                accepted_at__isnull=True,
                expires_at__gt=timezone.now(),
                inviter__active=True,
                inviter__role="platform",
                inviter__can_manage=True,
                inviter__user__is_active=True,
                inviter__user__is_verified=True,
            )
            if register:
                # An invitation must never replace an existing account's password.
                user = User.objects.create_user(email, password, is_verified=True)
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
                user=user, role=invitation.role, restaurant_id=invitation.restaurant_id
            )
            reauthenticate = (
                not register and grant.role == "platform" and (created or not grant.active)
            )
            if not created and not grant.active:
                grant.active = True
                grant.can_manage = False
                grant.save(update_fields=["active", "can_manage"])
            if reauthenticate:
                # Pre-existing customer sessions must never enroll a platform factor.
                revoke_all(user)
            invitation.accepted_at = timezone.now()
            invitation.save(update_fields=["accepted_at"])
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
    if not session.revoked_at:
        session.revoked_at = timezone.now()
        session.save(update_fields=["revoked_at"])
    return JsonResponse({})


@operator
def suspend(request, event):
    target = User.objects.select_for_update().filter(pk=event.target_user_id).first()
    if not target:
        return error("invalid")
    target.is_active = False
    target.save(update_fields=["is_active"])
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
