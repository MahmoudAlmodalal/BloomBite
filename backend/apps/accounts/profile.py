"""Private, self-scoped customer account endpoints."""

import re
from io import BytesIO

from django.contrib.auth.hashers import check_password
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.http import HttpResponse, JsonResponse
from django.urls import path
from django.utils import timezone
from PIL import Image, ImageOps

from .core import endpoint, error, revoke_all, session_data
from .models.core import LoginSession, User
from .verification import consume_code, issue_code


def _jpeg(upload):
    if upload.size > 5 * 1024 * 1024:
        raise ValueError
    with Image.open(upload, formats=["PNG", "JPEG", "WEBP"]) as image:
        if (
            Image.MIME.get(image.format) != upload.content_type
            or image.width * image.height > 12_000_000
            or getattr(image, "is_animated", False)
        ):
            raise ValueError
        image.thumbnail((768, 768))
        portrait = ImageOps.exif_transpose(image).convert("RGB")
        portrait.info.clear()
        output = BytesIO()
        portrait.save(output, "JPEG", quality=85)
        return output.getvalue()


@endpoint(method=("GET", "POST"), access="customer")
def profile(request):
    if request.GET:
        return error("invalid")
    if request.method == "GET":
        return JsonResponse(session_data(request.login_session))

    fields = {"name", "phone", "language", "theme"}
    if set(request.data) - fields or set(request.FILES) - {"photo"}:
        return error("invalid")
    user = request.identity
    changes = {}
    for key in fields.intersection(request.data):
        value = request.data[key]
        if not isinstance(value, str) or "\x00" in value:
            return error("invalid_" + key)
        value = value.strip()
        if key == "name" and (not value or len(value) > 150 or not value.isprintable()):
            return error("invalid_name")
        if (
            key == "phone"
            and value
            and (
                not re.fullmatch(r"\+?[0-9 ()-]{7,31}", value)
                or not 7 <= sum(c.isdigit() for c in value) <= 15
            )
        ):
            return error("invalid_phone")
        if key == "language" and value not in ("ar", "en"):
            return error("invalid_language")
        if key == "theme" and value not in ("light", "dark"):
            return error("invalid_theme")
        changes[key] = value

    if "photo" in request.FILES:
        try:
            changes["photo"] = _jpeg(request.FILES["photo"])
        except (OSError, ValueError, Image.DecompressionBombError, SyntaxError, EOFError):
            return error("invalid_photo")
    if not changes:
        return error("invalid")
    for key, value in changes.items():
        setattr(user, key, value)
    user.save(update_fields=changes)
    return JsonResponse(session_data(request.login_session))


@endpoint(method="GET", access="customer")
def photo(request):
    if request.GET or not request.identity.photo:
        return error("not_found", 404)
    return HttpResponse(bytes(request.identity.photo), content_type="image/jpeg")


def _email(data):
    raw = data.get("email")
    if not isinstance(raw, str):
        return None
    value = raw.strip().lower()
    try:
        validate_email(value)
    except ValidationError:
        return None
    return value if len(value) <= 254 else None


def _reauthenticated(user, password):
    return (
        isinstance(password, str)
        and len(password) <= 128
        and check_password(password, user.password)
    )


def _purpose(request):
    return f"email:{request.identity.pk}:{request.login_session.pk}"


@endpoint(access="customer")
def request_email(request):
    email = _email(request.data)
    if request.GET or not email or set(request.data) != {"email", "password"}:
        return error("invalid")
    if not _reauthenticated(request.identity, request.data["password"]):
        return error("invalid_password")
    if not issue_code(email, _purpose(request)):
        return error("throttled", 429)
    return JsonResponse({"ok": True})


@endpoint(access="customer")
@transaction.atomic
def verify_email(request):
    email = _email(request.data)
    if request.GET or not email or set(request.data) != {"email", "code"}:
        return error("invalid")
    user = User.objects.select_for_update().get(pk=request.identity.pk)
    if not LoginSession.objects.filter(pk=request.login_session.pk, revoked_at=None).exists():
        return error("unauthorized", 401)
    if not consume_code(email, _purpose(request), request.data["code"]):
        return error("invalid")
    try:
        with transaction.atomic():
            user.email = email
            user.save(update_fields=["email"])
    except IntegrityError:
        return error("invalid")
    LoginSession.objects.filter(user=user, revoked_at=None).exclude(
        pk=request.login_session.pk
    ).update(revoked_at=timezone.now())
    request.login_session.user = user
    return JsonResponse(session_data(request.login_session))


@endpoint(access="customer")
@transaction.atomic
def close(request):
    if request.GET or set(request.data) != {"password"}:
        return error("invalid")
    user = User.objects.select_for_update().get(pk=request.identity.pk)
    if user.closed_at:
        return JsonResponse({"ok": True})
    if not _reauthenticated(user, request.data["password"]):
        return error("invalid_password")
    user.closed_at = timezone.now()
    user.is_active = False
    user.save(update_fields=["closed_at", "is_active"])
    revoke_all(user)
    return JsonResponse({"ok": True})


urlpatterns = [
    path("account/profile", profile),
    path("account/photo", photo),
    path("account/email", request_email),
    path("account/email/verify", verify_email),
    path("account/close", close),
]
