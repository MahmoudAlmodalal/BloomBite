"""Platform-only pages for staff administration, customer support and audit."""

from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import F, Q
from django.urls import path
from django.utils import timezone

from . import audit, core
from .console import console_denial, render_console
from .models import Grant, Invitation, OperatorEvent, User
from .models.core import FINANCE_PERMISSIONS
from .rollout import maybe_redirect_console
from .validators import account_email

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
    redirect = maybe_redirect_console(request, "platform_admin", "/admin/staff", ("page",))
    if redirect is not None:
        return redirect
    status = _update_staff(request) if request.method == "POST" else 200
    staff = (
        Grant.objects.filter(role="platform", user__is_active=True, user__closed_at=None)
        .select_related("user")
        .only("user__email", "active", "revision", *_PERMISSIONS)
        .order_by("user__email")
    )
    return render_console(
        request,
        "accounts/platform_admin.html",
        {
            "staff": staff,
            "saved": request.method == "POST" and status == 200,
            "failure": status >= 400,
            "conflict": status == 409,
        },
        status=status,
    )


@core.endpoint(access="platform", method=("GET", "POST"))
@transaction.atomic
def support(request):
    denial = console_denial(request, "support")
    if denial is not None:
        return denial
    template = "accounts/platform_support.html"
    if request.method == "GET":
        redirect = maybe_redirect_console(request, "platform_admin", "/admin/customers")
        if redirect is not None:
            return redirect
        return render_console(request, template, {})

    query = request.POST.get("query", "").strip()
    user_id, email = _identifier(query), account_email(query)
    if not (user_id or email):
        audit.record(request, "customer_lookup", status=400)
        return render_console(request, template, {"invalid": True}, status=400)

    customers = User.objects.only("email", "phone", "is_active").filter(
        grants__role="customer", grants__active=True, closed_at=None, is_verified=True
    )
    customer = (customers.filter(pk=user_id) if user_id else customers.filter(email=email)).first()
    if not customer:
        audit.record(request, "customer_lookup", status=404)
        return render_console(request, template, {"missing": True}, status=404)

    audit.record(request, "customer_lookup", target_user_id=customer.pk)
    digits = "".join(char for char in customer.phone if char.isdigit())
    return render_console(
        request,
        template,
        {
            "customer_id": customer.pk,
            "active": customer.is_active,
            "masked_email": customer.email[:1] + "***@***",
            "masked_phone": "***" + digits[-2:] if len(digits) > 2 else "—",
        },
    )


@core.endpoint(access="platform", method="GET")
def history(request):
    denial = console_denial(request, "admin")
    if denial is not None:
        return denial
    redirect = maybe_redirect_console(request, "platform_admin", "/admin/audit", ("page",))
    if redirect is not None:
        return redirect
    events = OperatorEvent.objects.order_by("-created_at", "-id")
    page = Paginator(events, 30).get_page(request.GET.get("page"))
    return render_console(request, "accounts/platform_audit.html", {"events": page})


urlpatterns = [
    path("staff/console/admin", administration),
    path("staff/console/support", support),
    path("staff/console/audit", history),
]
