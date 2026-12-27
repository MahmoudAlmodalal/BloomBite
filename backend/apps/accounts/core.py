"""Shared HTTP boundary for cookie and native sessions."""

import hashlib
import json
import secrets
from datetime import timedelta
from functools import wraps

from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.core.exceptions import RequestDataTooBig
from django.db import OperationalError, transaction
from django.http import JsonResponse
from django.middleware.csrf import get_token, rotate_token
from django.urls import path
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_exempt, csrf_protect

from .models.core import FINANCE_PERMISSIONS, LoginSession, User


def error(code, status=400):
    return JsonResponse({"error": code}, status=status)


def revoke_all(user):
    LoginSession.objects.filter(user=user, revoked_at=None).update(revoked_at=timezone.now())


def _digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def _authenticate(request, access):
    header = request.headers.get("Authorization")
    if header is not None:
        scheme, _, token = header.partition(" ")
        if scheme.lower() != "bearer":
            return error("unauthorized", 401)
    else:
        token = request.COOKIES.get(settings.SESSION_COOKIE_NAME)
    if not token:
        return error("unauthorized", 401)
    session = (
        LoginSession.objects.select_related("user", "grant__restaurant")
        .filter(
            token_digest=_digest(token),
            native=header is not None,
            revoked_at=None,
            expires_at__gt=timezone.now(),
            user__is_active=True,
            user__is_verified=True,
            user__closed_at=None,
        )
        .first()
    )
    expected = request.headers.get("X-Identity-ID")
    if not session or (expected is not None and expected != str(session.user_id)):
        return error("unauthorized", 401)
    grant = session.grant
    if grant and grant.user_id != session.user_id:
        return error("unauthorized", 401)
    if grant and not grant.active and access != "logout":
        return error("unauthorized", 401)
    if grant and grant.role == "platform" and not session.mfa_verified:
        return error("forbidden", 403)
    if access not in ("auth", "logout") and (not grant or grant.role != access):
        return error("forbidden", 403)
    request.identity = session.user
    request.login_session = session
    request.user = session.user
    return None


def require_scope(request, access, *, legacy=False):
    """Recheck authority within the transaction, including the tab's expected grant."""
    data = request.GET if request.method == "GET" else request.data
    session = request.login_session
    expected = data.get("grant_id")
    if not (legacy and "grant_id" not in data):
        if type(expected) not in (int, str) or str(expected) != str(session.grant_id):
            return error("forbidden", 403)
        if hasattr(data, "getlist") and len(data.getlist("grant_id")) != 1:
            return error("invalid")
    current = (
        LoginSession.objects.select_for_update(of=("self", "grant"))
        .select_related("grant")
        .filter(
            pk=session.pk,
            user=request.identity,
            user__is_active=True,
            user__is_verified=True,
            user__closed_at=None,
            revoked_at=None,
            expires_at__gt=timezone.now(),
            grant_id=session.grant_id,
            grant__active=True,
            grant__user=request.identity,
        )
        .first()
    )
    if not current:
        return error("forbidden", 403)
    request.login_session = current
    return check_permission(current, access)


def check_permission(session, access):
    grant = session.grant
    if grant.role == "platform" and session.mfa_verified:
        allowed = {
            "admin": grant.can_manage,
            "operations": grant.can_manage or grant.operations,
            "support": grant.support,
            "finance": grant.finance,
            **{flag: getattr(grant, flag) for flag in FINANCE_PERMISSIONS},
        }
    elif grant.role == "driver":
        allowed = {"driver": True}
    elif grant.role == "restaurant":
        allowed = {
            "owner": grant.member_role == "owner",
            "manager": grant.member_role in ("owner", "manager"),
            "kitchen": grant.member_role in ("owner", "manager", "kitchen"),
        }
    else:
        allowed = {}
    return None if allowed.get(access) else error("forbidden", 403)


def endpoint(method="POST", access="public", *, native_login=False, web_login=False, json_csrf=False):
    methods = (method,) if isinstance(method, str) else method

    def decorate(view):
        @wraps(view)
        def dispatch(request):
            if access != "public":
                denied = _authenticate(request, access)
                if denied is not None:
                    return denied
            if request.content_type == "application/json":
                try:
                    data = json.loads(request.body)
                except (ValueError, RecursionError):
                    return error("invalid")
                if not isinstance(data, dict):
                    return error("invalid")
                request.data = data
            else:
                request.data = request.POST
            # PostgreSQL text rejects NUL and unpaired UTF-16 surrogates.
            for value in request.data.values():
                if isinstance(value, str):
                    if "\x00" in value:
                        return error("invalid")
                    try:
                        value.encode("utf-8")
                    except UnicodeEncodeError:
                        return error("invalid")
            return view(request)

        protected = csrf_protect(dispatch)

        @csrf_exempt
        @never_cache
        @wraps(view)
        def handle(request):
            if request.method not in methods:
                return error("method_not_allowed", 405)
            # Bearer requests never use ambient credentials. Web login must
            # always validate CSRF, even with forged native headers.
            bearer = access != "public" and "Authorization" in request.headers
            native = (
                not web_login
                and not request.COOKIES
                and (native_login or request.headers.get("X-BloomBite-Native") == "1")
            )
            try:
                if bearer or native:
                    return dispatch(request)
                response = protected(request)
                if (
                    json_csrf
                    and response.status_code == 403
                    and not getattr(request, "csrf_processing_done", False)
                ):
                    return error("csrf_failed", 403)
                return response
            except RequestDataTooBig:
                return error("too_large", 413)
            except OperationalError as exc:
                if getattr(exc.__cause__, "sqlstate", None) in ("40001", "40P01"):
                    return error("retry", 409)
                raise

        return handle

    return decorate


def session_data(login_session):
    user = login_session.user
    grants = []
    for grant in user.grants.filter(active=True).select_related("restaurant").order_by("pk"):
        restaurant = grant.restaurant
        grants.append(
            {
                "id": grant.pk,
                "role": grant.role,
                "can_manage": grant.can_manage,
                "member_role": grant.member_role,
                "operations": grant.operations or grant.can_manage,
                "support": grant.support,
                "finance": grant.finance,
                **{flag: getattr(grant, flag) for flag in FINANCE_PERMISSIONS},
                "restaurant_id": grant.restaurant_id,
                "restaurant_name": (
                    (restaurant.name_ar if user.language == "ar" else restaurant.name_en)
                    or restaurant.slug
                )
                if restaurant
                else None,
            }
        )
    return {
        "id": user.pk,
        "email": user.email,
        "name": user.name,
        "phone": user.phone,
        "language": user.language,
        "theme": user.theme,
        "has_photo": bool(user.photo),
        "grants": grants,
        "grant_id": login_session.grant_id,
        "mfa_verified": login_session.mfa_verified,
    }


@endpoint(method="GET")
def csrf(request):
    return JsonResponse({"csrfToken": get_token(request)})


@transaction.atomic
def _login(request, native):
    email, password = request.data.get("email"), request.data.get("password")
    if not isinstance(email, str) or not isinstance(password, str) or len(password) > 4096:
        return error("invalid_credentials", 401)
    user = User.objects.select_for_update().filter(email=email.strip().lower()).first()
    if not user:
        make_password(password)
        return error("invalid_credentials", 401)
    if not check_password(password, user.password) or not (
        user.is_verified and user.is_active and user.closed_at is None
    ):
        return error("invalid_credentials", 401)
    grants = user.grants.filter(active=True)
    if not grants.exists():
        return error("invalid_credentials", 401)
    if request.data.get("workspace") == "driver":
        selected = grants.select_for_update().filter(role="driver", driver__approved=True).first()
        if not selected:
            return error("driver_not_approved", 403)
    else:
        selected = grants.filter(role="customer").first()
    # Force concurrent password resets to restart a stale REPEATABLE READ
    # snapshot before they revoke sessions, including the one created below.
    user.last_login = timezone.now()
    user.save(update_fields=["last_login"])
    token = secrets.token_urlsafe(32)
    age = settings.SESSION_COOKIE_AGE
    session = LoginSession.objects.create(
        user=user,
        grant=selected,
        native=native,
        token_digest=_digest(token),
        expires_at=timezone.now() + timedelta(seconds=age),
    )
    data = session_data(session)
    if native:
        return JsonResponse({**data, "token": token})
    prior = request.COOKIES.get(settings.SESSION_COOKIE_NAME)
    if prior:
        LoginSession.objects.filter(
            token_digest=_digest(prior), native=False, revoked_at=None
        ).update(revoked_at=timezone.now())
    rotate_token(request)
    response = JsonResponse(data)
    response.set_cookie(
        settings.SESSION_COOKIE_NAME,
        token,
        max_age=age,
        httponly=True,
        secure=settings.SESSION_COOKIE_SECURE,
        samesite=settings.SESSION_COOKIE_SAMESITE,
    )
    return response


@endpoint(web_login=True)
def login(request):
    return _login(request, native=False)


@endpoint(native_login=True)
def native_login(request):
    return _login(request, native=True)


@endpoint(method="GET", access="auth")
def session(request):
    return JsonResponse(session_data(request.login_session))


@endpoint(access="logout")
def logout(request):
    current = request.login_session
    current.revoked_at = timezone.now()
    current.save(update_fields=["revoked_at"])
    response = JsonResponse({"ok": True})
    if not current.native:
        response.delete_cookie(settings.SESSION_COOKIE_NAME)
        rotate_token(request)
    return response


urlpatterns = [
    path("auth/csrf", csrf),
    path("auth/login", login),
    path("auth/native-login", native_login),
    path("auth/session", session),
    path("auth/logout", logout),
]
