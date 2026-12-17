"""Email ownership verification and password recovery."""

import base64
import secrets
from datetime import timedelta

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.urls import path
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac

from .core import endpoint, error, revoke_all
from .models.core import Grant, User
from .models.verification import EmailChallenge

MAX_SENDS = 5
MAX_ATTEMPTS = 5
REGISTER = "register"
RECOVER = "recover"


def _email(data):
    raw = data.get("email")
    if not isinstance(raw, str):
        return None
    email = raw.strip().lower()
    if len(email) > 254:
        return None
    try:
        validate_email(email)
    except ValidationError:
        return None
    return email


def _valid_password(password):
    if not isinstance(password, str) or not 8 <= len(password) <= 128:
        return False
    try:
        validate_password(password)
    except ValidationError:
        return False
    return True


def _digest(email, purpose, code):
    return salted_hmac(f"challenge:{purpose}", f"{email}:{code}", algorithm="sha256").hexdigest()


def _cipher(challenge):
    key = salted_hmac("accounts.challenge.mail", challenge.digest, algorithm="sha256").digest()
    return Fernet(base64.urlsafe_b64encode(key))


def deliver_challenge(challenge):
    """Lease by digest. Never hold a database lock during a network call."""
    current = EmailChallenge.objects.filter(
        pk=challenge.pk, pending_delivery=challenge.pending_delivery
    )
    now = timezone.now()
    if not current.filter(deliver_after__lte=now).update(deliver_after=now + timedelta(minutes=1)):
        return True
    if now >= challenge.expires_at or challenge.attempts >= MAX_ATTEMPTS:
        current.update(pending_delivery=None, deliver_after=None)
        return True
    try:
        code = _cipher(challenge).decrypt(bytes(challenge.pending_delivery)).decode()
        if code:
            label = {REGISTER: "registration", RECOVER: "password reset"}.get(
                challenge.purpose, "email change"
            )
            if not send_mail(
                f"BloomBite {label}",
                f"Your BloomBite {label} code is {code}. Never share this code.",
                None,
                [challenge.email],
            ):
                return False
    except (OSError, InvalidToken):
        return False
    current.update(pending_delivery=None, deliver_after=None)
    return True


@transaction.atomic
def issue_code(email, purpose, *, password=None):
    """Count even ineligible requests so throttling cannot disclose account existence."""
    now = timezone.now()
    try:
        with transaction.atomic():
            challenge, _ = EmailChallenge.objects.select_for_update().get_or_create(
                email=email,
                purpose=purpose,
                defaults={"window_start": now, "expires_at": now},
            )
    except IntegrityError as exc:
        # A simultaneous first request may be invisible at REPEATABLE READ.
        if getattr(exc.__cause__, "sqlstate", None) == "23505":
            return False
        raise
    if now >= challenge.window_start + timedelta(hours=1):
        challenge.window_start = now
        challenge.sends = 0
    if challenge.sends >= MAX_SENDS:
        return False
    challenge.sends += 1
    challenge.attempts = 0
    challenge.expires_at = now + timedelta(
        seconds=getattr(settings, "ACCOUNT_CODE_TTL_SECONDS", 600)
    )

    deliver = True
    if purpose == REGISTER:
        if password is not None:
            challenge.pending_password = make_password(password)
        if User.objects.filter(email=email).exists():
            challenge.pending_password = ""
        deliver = bool(challenge.pending_password)
    elif purpose.startswith("email:"):
        deliver = not User.objects.filter(email=email).exists()
    elif purpose == RECOVER:
        challenge.user = User.objects.filter(
            email=email, is_active=True, is_verified=True, closed_at=None
        ).first()
        deliver = challenge.user is not None

    code = f"{secrets.randbelow(1_000_000):06d}"
    while _digest(email, purpose, code) == challenge.digest:
        code = f"{secrets.randbelow(1_000_000):06d}"
    challenge.digest = _digest(email, purpose, code)
    # Give ineligible requests the same encryption and outbox-write path.
    challenge.pending_delivery = _cipher(challenge).encrypt(code.encode() if deliver else b"")
    challenge.deliver_after = now
    challenge.save()
    if settings.EMAIL_BACKEND == "django.core.mail.backends.locmem.EmailBackend":
        transaction.on_commit(lambda: deliver_challenge(challenge))
    return True


def _redeem(email, purpose, code, password=None):
    """Call within the transaction that applies the change. Commit failed attempts too."""
    challenge = (
        EmailChallenge.objects.select_for_update().filter(email=email, purpose=purpose).first()
    )
    if not challenge or not challenge.digest:
        return None, "invalid"
    if challenge.attempts >= MAX_ATTEMPTS:
        return None, "throttled"
    if challenge.expires_at <= timezone.now():
        return None, "expired"
    valid = (
        isinstance(code, str)
        and len(code) == 6
        and constant_time_compare(challenge.digest, _digest(email, purpose, code))
    )
    if purpose == REGISTER:
        # A resend must never activate a password pre-registered by another person.
        valid = (
            valid
            and challenge.pending_password
            and check_password(password, challenge.pending_password)
        )
    if not valid:
        challenge.attempts += 1
        challenge.save(update_fields=["attempts"])
        return None, "invalid"
    challenge.digest = ""
    challenge.pending_password = ""
    challenge.pending_delivery = None
    challenge.deliver_after = None
    challenge.save(
        update_fields=["digest", "pending_password", "pending_delivery", "deliver_after"]
    )
    return challenge, None


@transaction.atomic
def consume_code(email, purpose, code):
    challenge, _ = _redeem(email, purpose, code)
    return challenge is not None


def _request_code(request, purpose, *, register=False):
    email = _email(request.data)
    password = request.data.get("password") if register else None
    if not email or (register and not _valid_password(password)):
        return error("invalid")
    if not issue_code(email, purpose, password=password):
        return error("throttled", 429)
    return JsonResponse({"ok": True})


@endpoint()
def register(request):
    return _request_code(request, REGISTER, register=True)


@endpoint()
def resend(request):
    return _request_code(request, REGISTER)


@endpoint()
def recover(request):
    return _request_code(request, RECOVER)


@endpoint()
@transaction.atomic
def verify(request):
    email = _email(request.data)
    password = request.data.get("password")
    if not email or not _valid_password(password):
        return error("invalid")
    _, failure = _redeem(email, REGISTER, request.data.get("code"), password)
    if failure:
        return error(failure, 429 if failure == "throttled" else 400)
    if User.objects.filter(email=email).exists():
        return error("invalid")
    try:
        with transaction.atomic():
            user = User.objects.create_user(email, password, is_verified=True)
    except IntegrityError as exc:
        if getattr(exc.__cause__, "sqlstate", None) == "23505":
            return error("invalid")
        raise
    Grant.objects.create(user=user, role="customer")
    return JsonResponse({"ok": True})


@endpoint()
@transaction.atomic
def reset(request):
    email = _email(request.data)
    password = request.data.get("password")
    if not email or not _valid_password(password):
        return error("invalid")
    challenge, failure = _redeem(email, RECOVER, request.data.get("code"))
    if failure:
        return error(failure, 429 if failure == "throttled" else 400)
    user = (
        User.objects.select_for_update()
        .filter(pk=challenge.user_id, email=email, is_active=True, is_verified=True, closed_at=None)
        .first()
    )
    if user is None:
        return error("invalid")
    user.set_password(password)
    user.save(update_fields=["password"])
    revoke_all(user)
    return JsonResponse({"ok": True})


urlpatterns = [
    path("auth/register", register),
    path("auth/resend", resend),
    path("auth/verify", verify),
    path("auth/recover", recover),
    path("auth/reset", reset),
]
