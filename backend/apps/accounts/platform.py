"""Platform-only pages for staff administration, customer support and audit."""

from django.db import transaction
from django.db.models import F, Q
from django.urls import path
from django.utils import timezone

from . import audit, core
from .console import console_denial, legacy_html_retired
from .models import Grant, Invitation, User
from .models.core import FINANCE_PERMISSIONS
from .rollout import maybe_redirect_console

_PERMISSIONS = ("can_manage", "operations", "support", "finance", *FINANCE_PERMISSIONS)


def _identifier(value):
    if value.isascii() and value.isdigit() and len(value) <= 10 and 0 < int(value) < 2**31:
        return int(value)
    return None


def _update_staff(request):
    form = request.POST
    target_id = _identifier(form.get("target", ""))
    reason = form.get("reason", "").strip()
    if not target_id or not 0 < len(reason) <= 500 or not reason.isprintable():
        return 400
    if target_id == request.login_session.grant_id:
        return 403
    target = (
        Grant.objects.select_related("user")
        .select_for_update()
        .filter(pk=target_id, role="platform", user__is_active=True, user__closed_at=None)
        .first()
    )
    if target is None:
        return 403
    if form.get("revision") != str(target.revision):
        return 409
    action = form.get("action")
    if action == "permissions" and target.active:
        after = {key: form.get(key) == "on" for key in _PERMISSIONS}
    elif action in ("suspend", "restore"):
        after = {"active": action == "restore"}
    else:
        return 400
    before = {key: getattr(target, key) for key in after}
    if before == after:
        return 400
    for key, value in after.items():
        setattr(target, key, value)
    target.revision += 1
    target.save(update_fields=[*after, "revision"])
    # Invalidate stale REPEATABLE READ snapshots racing a login or new invitation.
    User.objects.filter(pk=target.user_id).update(last_login=F("last_login"))
    if any(before[key] and not after[key] for key in after):
        stale = Q(inviter=target)
        if action == "suspend":
            stale |= Q(role="platform", email=target.user.email)
        Invitation.objects.filter(stale, accepted_at=None, revoked_at=None).update(
            revoked_at=timezone.now()
        )
    core.revoke_all(target.user)
    audit.record(
        request,
        f"platform_{action}",
        target_user_id=target.user_id,
        reason=reason,
        before=before,
        after=after,
    )
    return 200


@core.endpoint(access="platform", method=("GET", "POST"))
@transaction.atomic
def administration(request):
    denial = console_denial(request, "admin")
    if denial is not None:
        return denial
    if request.method == "POST":
        return legacy_html_retired()
    redirect = maybe_redirect_console(request, "platform_admin", "/admin/staff", ("page",))
    if redirect is not None:
        return redirect
    return legacy_html_retired()


@core.endpoint(access="platform", method=("GET", "POST"))
@transaction.atomic
def support(request):
    denial = console_denial(request, "support")
    if denial is not None:
        return denial
    if request.method == "POST":
        return legacy_html_retired()
    redirect = maybe_redirect_console(request, "platform_admin", "/admin/customers")
    if redirect is not None:
        return redirect
    return legacy_html_retired()


@core.endpoint(access="platform", method="GET")
def history(request):
    denial = console_denial(request, "admin")
    if denial is not None:
        return denial
    redirect = maybe_redirect_console(request, "platform_admin", "/admin/audit", ("page",))
    if redirect is not None:
        return redirect
    return legacy_html_retired()


urlpatterns = [
    path("staff/console/admin", administration),
    path("staff/console/support", support),
    path("staff/console/audit", history),
]
