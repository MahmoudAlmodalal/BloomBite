import base64
from datetime import timedelta

import pyotp
from cryptography.fernet import Fernet
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.urls import path
from django.utils import timezone
from django.utils.crypto import salted_hmac

from .core import endpoint, error, session_data
from .models.core import Grant
from .models.staff import PlatformFactor


def _cipher(user):
    # Domain-separate the key per account. A database dump alone cannot reveal a seed.
    key = salted_hmac("accounts.platform.totp", str(user.pk), algorithm="sha256").digest()
    return Fernet(base64.urlsafe_b64encode(key))


@endpoint(access="auth")
@transaction.atomic
def enroll(request):
    if not request.identity.grants.filter(role="platform", active=True).exists():
        return error("forbidden", 403)
    try:
        factor, _ = PlatformFactor.objects.select_for_update().get_or_create(
            user=request.identity,
            defaults={"attempts_since": timezone.now(), "ciphertext": b""},
        )
    except IntegrityError:
        # A simultaneous first enrollment can be outside this transaction's snapshot.
        return error("retry", 409)
    if factor.enrolled:
        return error("already_enrolled", 409)
    secret = pyotp.random_base32()
    factor.pending_session = request.login_session
    factor.ciphertext = _cipher(request.identity).encrypt(secret.encode())
    factor.save(update_fields=["pending_session", "ciphertext"])
    return JsonResponse({"secret": secret})


@endpoint(access="auth")
@transaction.atomic
def verify(request):
    user = request.identity
    session = request.login_session
    if not user.grants.filter(role="platform", active=True).exists():
        return error("forbidden", 403)
    factor = PlatformFactor.objects.select_for_update().filter(user=user).first()
    if not factor or (not factor.enrolled and factor.pending_session_id != session.pk):
        return error("enrollment_required", 403)
    now = timezone.now()
    if now >= factor.attempts_since + timedelta(minutes=5):
        factor.failures = 0
        factor.attempts_since = now
    if factor.failures >= 5:
        return error("throttled", 429)

    code = request.data.get("code")
    otp = pyotp.TOTP(_cipher(user).decrypt(bytes(factor.ciphertext)).decode())
    step = -1
    if isinstance(code, str) and len(code) == otp.digits and code.isascii() and code.isdigit():
        # Allow one step of clock drift and persist the matching step to prevent replay.
        for offset in (0, -1, 1):
            when = now + timedelta(seconds=offset * otp.interval)
            if otp.verify(code, for_time=when):
                step = otp.timecode(when)
                break
    if step <= factor.last_step:
        factor.failures += 1
        factor.save(update_fields=["attempts_since", "failures"])
        return error("invalid")

    factor.last_step = step
    factor.enrolled = True
    factor.pending_session = None
    factor.failures = 0
    factor.save()
    session.mfa_verified = True
    session.save(update_fields=["mfa_verified"])
    return JsonResponse(session_data(session))


@endpoint(access="auth")
def select_workspace(request):
    grant_id = request.data.get("grant_id")
    if set(request.data) != {"grant_id"} or type(grant_id) is not int or not 0 < grant_id < 2**63:
        return error("invalid")
    grant = request.identity.grants.filter(pk=grant_id, active=True).first()
    if not grant:
        return error("forbidden", 403)
    session = request.login_session
    if grant.role == "driver":
        driver = getattr(grant, "driver", None)
        if not driver or not driver.approved:
            return error("driver_not_approved", 403)
    if grant.role == "platform" and not session.mfa_verified:
        return error("mfa_required", 403)
    session.grant = grant
    session.save(update_fields=["grant"])
    return JsonResponse(session_data(session))


@endpoint(method="GET", access="auth")
def workspace(request):
    session = request.login_session
    if request.GET and (
        set(request.GET) != {"grant_id"}
        or request.GET.getlist("grant_id") != [str(session.grant_id)]
    ):
        return error("forbidden", 403)
    # Resolve through the active assignments for this user, never a caller-supplied scope.
    grants = session_data(session)["grants"]
    scope = next((g for g in grants if g["id"] == session.grant_id), None)
    if not scope or (scope["role"] == "platform" and not session.mfa_verified):
        return error("forbidden", 403)
    if scope["role"] == "restaurant":
        scope["member_count"] = (
            Grant.objects.active_members().filter(restaurant_id=scope["restaurant_id"]).count()
        )
    return JsonResponse(scope)


urlpatterns = [
    path("auth/mfa/enroll", enroll),
    path("auth/mfa/verify", verify),
    path("workspace/select", select_workspace),
    path("workspace", workspace),
]
