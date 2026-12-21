"""Browser-only restaurant operations, served through the same-origin staff proxy."""

import json
from secrets import token_urlsafe
from uuid import UUID

from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import Case, Value, When
from django.shortcuts import render
from django.urls import path

from apps.catalog.models import Restaurant
from apps.catalog.services.onboarding import PROFILE_FIELDS, profile_data
from apps.delivery.models import fleet_enabled

from . import core
from .onboarding import run_action
from .rollout import maybe_redirect_console, redirect_product_page

STATES = {
    "draft": ("Draft", "مسودة"),
    "submitted": ("Submitted", "قيد المراجعة"),
    "returned": ("Returned", "معادة للتعديل"),
    "approved": ("Approved", "معتمدة"),
}
WARNINGS = {
    "incomplete_profile": ("Profile incomplete", "الملف غير مكتمل"),
    "no_owner": ("No active owner", "لا يوجد مالك نشط"),
    "no_menu": ("No visible dishes", "لا توجد أطباق ظاهرة"),
    "ordering_unavailable": ("Ordering service unavailable", "خدمة الطلبات غير متاحة"),
    "unpublished": ("Not published", "غير منشور"),
    "suspended": ("Suspended", "موقوف"),
}
ERRORS = {
    "invalid_slug": ("Enter a valid slug.", "أدخل معرّف رابط صالحًا."),
    "slug_taken": ("This slug is already in use.", "معرّف الرابط مستخدم بالفعل."),
    "invalid_profile": ("Check the profile fields.", "تحقق من حقول الملف."),
    "invalid_email": ("Check the email address.", "تحقق من البريد الإلكتروني."),
    "invalid_phone": ("Check the phone number.", "تحقق من رقم الهاتف."),
    "incomplete_profile": (
        "Complete both languages, phone and email.",
        "أكمل اللغتين والهاتف والبريد الإلكتروني.",
    ),
    "invalid_transition": ("This action is no longer available.", "هذا الإجراء لم يعد متاحًا."),
    "stale_revision": (
        "Review the latest changes before retrying.",
        "راجع آخر التغييرات قبل إعادة المحاولة.",
    ),
    "reason_required": ("Enter a reason.", "أدخل السبب."),
    "invalid_reason": ("Enter a reason of up to 500 characters.", "أدخل سببًا لا يزيد عن 500 حرف."),
    "delivery_failed": ("Invitation could not be delivered.", "تعذّر إرسال الدعوة."),
    "already_member": ("This person is already a member.", "هذا الشخص عضو بالفعل."),
    "last_owner": ("Another owner must join first.", "يجب أن ينضم مالك آخر أولًا."),
    "retry": ("Refresh and try again.", "حدّث الصفحة وحاول مجددًا."),
    "invalid": ("Check the submitted details.", "تحقق من التفاصيل المرسلة."),
}


def console_denial(request, capability):
    session = request.login_session
    if session.native:
        return core.error("forbidden", 403)
    if request.method == "POST":
        return core.require_scope(request, capability)
    return core.check_permission(session, capability)


def render_console(request, template, context, *, status=200):
    if status == 200:
        redirect = redirect_product_page(request, template)
        if redirect is not None:
            return redirect
    user = request.identity
    en = user.language == "en"
    prefix = f"/{user.language}/dark" if user.theme == "dark" else ("/en" if en else "")
    nonce = token_urlsafe()
    response = render(
        request,
        template,
        {
            **context,
            "grant": request.login_session.grant,
            "en": en,
            "theme": user.theme,
            "account_url": prefix + "/account",
            "nonce": nonce,
            "platform_dispatch_enabled": fleet_enabled("platform"),
        },
        status=status,
    )
    response["Content-Security-Policy"] = (
        f"default-src 'none'; style-src 'nonce-{nonce}'; frame-ancestors 'none'; "
        "base-uri 'none'; form-action 'self'"
    )
    response["Referrer-Policy"] = "same-origin"
    response["X-Frame-Options"] = "DENY"
    return response


def _queue(request, context, status):
    locale = 0 if request.identity.language == "en" else 1
    restaurants = (
        Restaurant.objects.select_related("application")
        .annotate(
            review_state=Case(
                When(application__isnull=False, then="application__state"),
                When(is_visible=True, then=Value("approved")),
                default=Value("draft"),
            ),
        )
        .order_by(
            Case(When(review_state="submitted", then=0), default=1),
            "application__updated_at",
            "id",
        )
    )
    state = request.GET.get("state", "")
    if state in STATES:
        restaurants = restaurants.filter(review_state=state)
    page = Paginator(restaurants, 30).get_page(request.GET.get("page"))
    for restaurant in page:
        application = getattr(restaurant, "application", None) or restaurant
        restaurant.title = application.name_en if locale == 0 else application.name_ar
        restaurant.status_label = STATES[restaurant.review_state][locale]
    context.update(
        page=page,
        state=state,
        states={key: label[locale] for key, label in STATES.items()},
    )
    return render_console(request, "accounts/console_queue.html", context, status=status)


def _detail(request, restaurant, context, status):
    locale = 0 if request.identity.language == "en" else 1
    profile = profile_data(restaurant)
    owners = (
        restaurant.grant_set.active_members()
        .select_related("user")
        .filter(member_role="owner")
        .order_by("id")
    )
    context.update(
        profile=profile,
        title=(profile["name_en"] if locale == 0 else profile["name_ar"]) or restaurant.slug,
        status_label=STATES[profile["state"]][locale],
        warnings=[WARNINGS[key][locale] for key in profile["warnings"]],
        owners=owners,
    )
    return render_console(request, "accounts/console_detail.html", context, status=status)


@core.endpoint(access="platform", method=("GET", "POST"))
@transaction.atomic
def restaurant_console(request):
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial
    posting = request.method == "POST"
    data = request.data if posting else request.GET
    action = data.get("action") if posting else None
    restaurant = None
    if "restaurant_id" in data or (posting and action != "create"):
        try:
            restaurant = Restaurant.objects.get(pk=UUID(str(data.get("restaurant_id"))))
        except (ValueError, Restaurant.DoesNotExist):
            return core.error("not_found", 404)

    if not posting:
        target = f"/admin/restaurants/{restaurant.pk}" if restaurant else "/admin/restaurants"
        allowed = () if restaurant else ("state", "page")
        redirect = maybe_redirect_console(request, "onboarding", target, allowed_params=allowed)
        if redirect is not None:
            return redirect

    context = {}
    status = 200
    if posting:
        result = run_action(request, action, restaurant)
        status = result.status_code
        response = json.loads(result.content)
        if status >= 400:
            locale = 0 if request.identity.language == "en" else 1
            context["error"] = ERRORS.get(response["error"], ERRORS["invalid"])[locale]
            context["slug"] = data.get("slug", "")
            if action == "save" and status == 400:
                context["inputs"] = {key: data.get(key, "") for key in PROFILE_FIELDS}
        else:
            restaurant = Restaurant.objects.get(
                pk=response["id"] if action == "create" else restaurant.pk
            )
            context["completed"] = action
    if restaurant:
        return _detail(request, restaurant, context, status)
    return _queue(request, context, status)


urlpatterns = [path("staff/console", restaurant_console)]
