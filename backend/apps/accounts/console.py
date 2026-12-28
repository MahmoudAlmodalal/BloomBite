"""Browser-only restaurant operations, served through the same-origin staff proxy."""

from uuid import UUID

from django.db import transaction
from django.http import JsonResponse
from django.urls import path

from apps.catalog.models import Restaurant

from . import core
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


def legacy_html_retired():
    response = JsonResponse({"error": "legacy_html_retired"}, status=410)
    response["Cache-Control"] = "no-store"
    return response


def render_console(request, template, context, *, status=200):
    if status == 200:
        redirect = redirect_product_page(request, template)
        if redirect is not None:
            return redirect
    return legacy_html_retired()


@core.endpoint(access="platform", method=("GET", "POST"))
@transaction.atomic
def restaurant_console(request):
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial
    if request.method == "POST":
        return legacy_html_retired()
    restaurant = None
    if "restaurant_id" in request.GET:
        try:
            restaurant = Restaurant.objects.get(pk=UUID(str(request.GET.get("restaurant_id"))))
        except (ValueError, Restaurant.DoesNotExist):
            return core.error("not_found", 404)

    target = f"/admin/restaurants/{restaurant.pk}" if restaurant else "/admin/restaurants"
    allowed = () if restaurant else ("state", "page")
    redirect = maybe_redirect_console(request, "onboarding", target, allowed_params=allowed)
    if redirect is not None:
        return redirect
    return legacy_html_retired()


urlpatterns = [path("staff/console", restaurant_console)]
