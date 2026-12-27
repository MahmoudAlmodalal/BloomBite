"""Owner and reviewer HTML dashboards for promotion offers and review decisions."""

from datetime import UTC
from uuid import UUID

from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import Case, When
from django.urls import path
from django.utils import timezone

from apps.accounts import audit, core
from apps.accounts.console import console_denial, render_console
from apps.accounts.models import Grant
from apps.accounts.rollout import maybe_redirect_console
from apps.catalog.models import MenuItem, Restaurant

from .eligibility import promotions_enabled
from .models import Campaign, CampaignEvent
from .services import (
    PromotionError,
    create_campaign,
    review_campaign,
    save_draft,
    submit_campaign,
)

STATUS_LABELS = {
    Campaign.Status.DRAFT: ("Draft", "مسودة"),
    Campaign.Status.SUBMITTED: ("Submitted", "قيد المراجعة"),
    Campaign.Status.APPROVED: ("Approved", "معتمد"),
    Campaign.Status.REJECTED: ("Rejected", "مرفوض"),
    Campaign.Status.PAUSED: ("Paused", "متوقف مؤقتًا"),
    "superseded": ("Superseded", "مستبدل"),
}

EVENT_LABELS = {
    CampaignEvent.Action.CREATED: ("Created", "تم الإنشاء"),
    CampaignEvent.Action.SAVED: ("Draft saved", "تم حفظ المسودة"),
    CampaignEvent.Action.SUBMITTED: ("Submitted for review", "تم الإرسال للمراجعة"),
    CampaignEvent.Action.APPROVED: ("Approved", "تمت الموافقة"),
    CampaignEvent.Action.REJECTED: ("Rejected", "تم الرفض"),
    CampaignEvent.Action.PAUSED: ("Paused", "تم الإيقاف المؤقت"),
    CampaignEvent.Action.RESUMED: ("Resumed", "تم الاستئناف"),
}

ERRORS = {
    "invalid_promotion": (
        "Check all offer fields, window dates (ISO-8601 with timezone), benefits, limits, targets, and funding totaling 100%.",
        "تحقق من جميع حقول العرض وتواريخ الفترة (ISO-8601 مع المنطقة الزمنية) والخصم والحدود والأهداف والتمويل بمجموع 100%.",
    ),
    "code_taken": (
        "This offer code is already in use.",
        "رمز العرض مستخدم بالفعل.",
    ),
    "stale_revision": (
        "This offer was updated by another request. Review the latest state before retrying.",
        "تم تحديث هذا العرض بواسطة طلب آخر. راجع آخر حالة قبل إعادة المحاولة.",
    ),
    "invalid_transition": (
        "This action is not available in the current offer status.",
        "هذا الإجراء غير متاح في حالة العرض الحالية.",
    ),
    "reason_required": (
        "Enter a rejection reason.",
        "أدخل سبب الرفض.",
    ),
    "forbidden": (
        "You do not have permission for all selected restaurants.",
        "ليست لديك صلاحية لجميع المطاعم المحددة.",
    ),
    "invalid": (
        "Check the submitted details and try again.",
        "تحقق من التفاصيل المرسلة وحاول مرة أخرى.",
    ),
}

COMPLETED = {
    "create": ("Offer draft created.", "تم إنشاء مسودة العرض."),
    "save": ("Offer draft saved.", "تم حفظ مسودة العرض."),
    "submit": ("Offer submitted for review.", "تم إرسال العرض للمراجعة."),
    "approve": ("Offer approved.", "تمت الموافقة على العرض."),
    "reject": ("Offer rejected.", "تم رفض العرض."),
    "pause": ("Offer paused.", "تم إيقاف العرض مؤقتًا."),
    "resume": ("Offer resumed.", "تم استئناف العرض."),
}

SCALAR_FORM_KEYS = (
    "code",
    "title_en",
    "title_ar",
    "terms_en",
    "terms_ar",
    "active_from",
    "active_until",
    "min_spend",
    "currency",
    "benefit_type",
    "benefit_value",
    "benefit_cap",
    "budget",
    "max_uses",
    "per_account_limit",
    "platform_funding_percent",
    "restaurant_funding_percent",
)


def _locale(request):
    return 0 if request.identity.language == "en" else 1


def _single(data, key):
    if hasattr(data, "getlist"):
        values = data.getlist(key)
        if len(values) > 1:
            return None, False
        return (values[0] if values else ""), True
    value = data.get(key, "")
    return ("" if value is None else value), True


def _parse_uuid(raw):
    if not isinstance(raw, str) or not raw:
        return None
    try:
        return UUID(raw)
    except ValueError:
        return None


def _parse_revision(raw):
    if isinstance(raw, str) and raw.isascii() and raw.isdigit() and 0 < int(raw) < 2**63:
        return int(raw)
    return None


def _owner_denial(request):
    session = request.login_session
    if session.native:
        return core.error("forbidden", 403)
    if request.method == "POST":
        return core.require_scope(request, "owner")
    return core.check_permission(session, "owner")


def _extract_offer_payload(data):
    payload = {}
    for key in SCALAR_FORM_KEYS:
        value, ok = _single(data, key)
        if not ok:
            return None
        payload[key] = value
    if hasattr(data, "getlist"):
        payload["eligible_restaurant_ids"] = [
            v for v in data.getlist("eligible_restaurant_ids") if v != ""
        ]
        payload["eligible_item_ids"] = [v for v in data.getlist("eligible_item_ids") if v != ""]
    else:
        payload["eligible_restaurant_ids"] = data.get("eligible_restaurant_ids", [])
        payload["eligible_item_ids"] = data.get("eligible_item_ids", [])
    return payload


def _version_form_values(campaign, version):
    if version is None:
        return {
            **{key: "" for key in SCALAR_FORM_KEYS},
            "currency": "ILS",
            "benefit_type": "fixed",
            "min_spend": "0.00",
            "eligible_restaurant_ids": [],
            "eligible_item_ids": [],
        }
    return {
        "code": campaign.code,
        "title_en": version.title_en,
        "title_ar": version.title_ar,
        "terms_en": version.terms_en,
        "terms_ar": version.terms_ar,
        "active_from": version.active_from.astimezone(UTC).isoformat(),
        "active_until": version.active_until.astimezone(UTC).isoformat(),
        "min_spend": str(version.min_spend),
        "currency": version.currency,
        "benefit_type": version.benefit_type,
        "benefit_value": str(version.benefit_value),
        "benefit_cap": str(version.benefit_cap) if version.benefit_cap is not None else "",
        "budget": str(version.budget),
        "max_uses": str(version.max_uses) if version.max_uses is not None else "",
        "per_account_limit": (
            str(version.per_account_limit) if version.per_account_limit is not None else ""
        ),
        "platform_funding_percent": str(version.platform_funding_percent),
        "restaurant_funding_percent": str(version.restaurant_funding_percent),
        "eligible_restaurant_ids": [
            str(pk) for pk in version.eligible_restaurants.values_list("pk", flat=True)
        ],
        "eligible_item_ids": [
            str(pk) for pk in version.eligible_items.values_list("pk", flat=True)
        ],
    }


def _annotate_version(version, idx, now, *, detail=True):
    version.status_label = STATUS_LABELS.get(version.status, (version.status, version.status))[idx]
    version.is_expired = version.active_until <= now
    if detail:
        version.restaurant_names = [
            (r.name_en if idx == 0 else r.name_ar) or r.slug
            for r in version.eligible_restaurants.all()
        ]
        version.item_names = [
            (item.name_en if idx == 0 else item.name_ar) for item in version.eligible_items.all()
        ]
    return version


def _campaign_detail_queryset():
    return Campaign.objects.select_related(
        "restaurant", "active_version", "reviewed_by", "created_by"
    ).prefetch_related(
        "versions__eligible_restaurants",
        "versions__eligible_items",
        "versions__reviewed_by",
        "events__actor",
        "events__version",
    )


def _load_detail(campaign_id, *, restaurant=None):
    qs = _campaign_detail_queryset().filter(pk=campaign_id)
    if restaurant is not None:
        qs = qs.filter(restaurant=restaurant)
    return qs.first()


def _decorate_campaign(campaign, idx, now, *, detail=True):
    campaign.status_label = STATUS_LABELS.get(campaign.status, (campaign.status, campaign.status))[
        idx
    ]
    campaign.restaurant_title = (
        campaign.restaurant.name_en if idx == 0 else campaign.restaurant.name_ar
    ) or campaign.restaurant.slug
    versions = sorted(campaign.versions.all(), key=lambda item: item.number, reverse=True)
    for version in versions:
        _annotate_version(version, idx, now, detail=detail)
    campaign.version_history = versions
    campaign.latest_version = versions[0] if versions else None
    campaign.active_version_annotated = (
        _annotate_version(campaign.active_version, idx, now, detail=detail)
        if campaign.active_version
        else None
    )
    campaign.is_expired = bool(
        (campaign.active_version_annotated and campaign.active_version_annotated.is_expired)
        or (
            not campaign.active_version_annotated
            and campaign.latest_version
            and campaign.latest_version.is_expired
        )
    )
    campaign.can_resume = bool(
        campaign.status == Campaign.Status.PAUSED
        and campaign.active_version_annotated
        and not campaign.active_version_annotated.is_expired
    )
    if detail:
        events = list(campaign.events.all())
        for event in events:
            event.action_label = EVENT_LABELS.get(event.action, (event.action, event.action))[idx]
            event.from_label = (
                STATUS_LABELS.get(event.from_status, (event.from_status, event.from_status))[idx]
                if event.from_status
                else ""
            )
            event.to_label = (
                STATUS_LABELS.get(event.to_status, (event.to_status, event.to_status))[idx]
                if event.to_status
                else ""
            )
        campaign.event_history = events
    return campaign


def _managed_options(actor, restaurant, idx):
    managed_ids = list(
        Grant.objects.filter(
            user=actor,
            role="restaurant",
            active=True,
            member_role__in=("owner", "manager"),
            restaurant__suspended=False,
        ).values_list("restaurant_id", flat=True)
    )
    if restaurant.pk not in managed_ids:
        managed_ids.append(restaurant.pk)
    restaurants = list(
        Restaurant.objects.filter(pk__in=managed_ids, suspended=False).order_by("slug")
    )
    for item in restaurants:
        item.title = (item.name_en if idx == 0 else item.name_ar) or item.slug
    items = list(
        MenuItem.objects.select_related("section__restaurant")
        .filter(section__restaurant_id__in=[r.pk for r in restaurants])
        .order_by("section__restaurant__slug", "name_en")
    )
    for item in items:
        item.title = item.name_en if idx == 0 else item.name_ar
        item.restaurant_title = (
            item.section.restaurant.name_en if idx == 0 else item.section.restaurant.name_ar
        ) or item.section.restaurant.slug
    return restaurants, items


def board_context(
    request,
    *,
    mode,
    selected=None,
    error_msg=None,
    completed_msg=None,
    form_values=None,
    restaurant=None,
):
    idx = _locale(request)
    now = timezone.now()
    status_filter = request.GET.get("status", "").strip()
    valid_statuses = [
        Campaign.Status.DRAFT,
        Campaign.Status.SUBMITTED,
        Campaign.Status.APPROVED,
        Campaign.Status.REJECTED,
        Campaign.Status.PAUSED,
    ]
    if status_filter not in valid_statuses:
        status_filter = ""

    qs = Campaign.objects.select_related("restaurant", "active_version").prefetch_related(
        "versions"
    )
    if mode == "owner":
        qs = qs.filter(restaurant=restaurant).order_by("-updated_at", "-id")
    else:
        qs = qs.order_by(
            Case(When(status=Campaign.Status.SUBMITTED, then=0), default=1),
            "-updated_at",
            "-id",
        )
    if status_filter:
        qs = qs.filter(status=status_filter)

    page = Paginator(qs, 25).get_page(request.GET.get("page"))
    for item in page:
        _decorate_campaign(item, idx, now, detail=False)

    if selected is not None:
        _decorate_campaign(selected, idx, now, detail=True)

    context = {
        "mode": mode,
        "promotions_enabled": promotions_enabled(),
        "page": page,
        "status_filter": status_filter,
        "status_choices": [(key, STATUS_LABELS[key][idx]) for key in valid_statuses],
        "selected": selected,
        "error_msg": error_msg,
        "completed_msg": completed_msg,
        "base_url": (
            "/api/v1/workspace/promotions/dashboard"
            if mode == "owner"
            else "/api/v1/staff/console/promotions"
        ),
    }

    if mode == "owner":
        restaurants, items = _managed_options(request.identity, restaurant, idx)
        if form_values is None:
            latest = selected.latest_version if selected is not None else None
            form_values = _version_form_values(selected, latest)
            if selected is None:
                form_values["eligible_restaurant_ids"] = [str(restaurant.pk)]
        context.update(
            {
                "restaurant": restaurant,
                "managed_restaurants": restaurants,
                "managed_items": items,
                "form_values": form_values,
            }
        )

    return context


def _render_dashboard(request, *, status=200, **kwargs):
    target = "/workspace/promotions" if kwargs["mode"] == "owner" else "/admin/promotions"
    redirect = maybe_redirect_console(
        request, "promotions", target, ("campaign_id", "status", "page")
    )
    if redirect is not None:
        return redirect
    context = board_context(request, **kwargs)
    return render_console(request, "promotions/dashboard.html", context, status=status)


@core.endpoint(method=("GET", "POST"), access="restaurant")
@transaction.atomic
def owner_dashboard(request):
    denial = _owner_denial(request)
    if denial is not None:
        return denial
    idx = _locale(request)
    restaurant = request.login_session.grant.restaurant

    if request.method == "POST":
        if not request.POST:
            return core.error("invalid")
        action, ok_action = _single(request.data, "action")
        if not ok_action or action not in ("create", "save", "submit"):
            return _render_dashboard(
                request,
                mode="owner",
                restaurant=restaurant,
                status=400,
                error_msg=ERRORS["invalid"][idx],
            )
        if action == "create":
            payload = _extract_offer_payload(request.data)
            if payload is None:
                return _render_dashboard(
                    request,
                    mode="owner",
                    restaurant=restaurant,
                    status=400,
                    error_msg=ERRORS["invalid"][idx],
                )
            with transaction.atomic():
                try:
                    campaign = create_campaign(request.identity, restaurant, payload)
                except PromotionError as exc:
                    return _render_dashboard(
                        request,
                        mode="owner",
                        restaurant=restaurant,
                        status=exc.status,
                        error_msg=ERRORS.get(exc.code, ERRORS["invalid"])[idx],
                        form_values=payload,
                    )
                selected = _load_detail(campaign.pk, restaurant=restaurant)
            return _render_dashboard(
                request,
                mode="owner",
                restaurant=restaurant,
                selected=selected,
                completed_msg=COMPLETED["create"][idx],
            )

        raw_id, ok_id = _single(request.data, "campaign_id")
        raw_rev, ok_rev = _single(request.data, "revision")
        pk = _parse_uuid(raw_id) if ok_id else None
        if pk is None:
            return core.error("not_found", 404)
        revision = _parse_revision(raw_rev) if ok_rev else None
        payload = _extract_offer_payload(request.data) if action == "save" else None
        if action == "save" and payload is None:
            selected = _load_detail(pk, restaurant=restaurant)
            if selected is None:
                return core.error("not_found", 404)
            return _render_dashboard(
                request,
                mode="owner",
                restaurant=restaurant,
                selected=selected,
                status=400,
                error_msg=ERRORS["invalid"][idx],
            )

        with transaction.atomic():
            campaign = (
                Campaign.objects.select_for_update().filter(pk=pk, restaurant=restaurant).first()
            )
            if campaign is None:
                return core.error("not_found", 404)
            try:
                if action == "save":
                    save_draft(request.identity, campaign, payload, revision)
                else:
                    submit_campaign(request.identity, campaign, revision)
            except PromotionError as exc:
                selected = _load_detail(campaign.pk, restaurant=restaurant)
                return _render_dashboard(
                    request,
                    mode="owner",
                    restaurant=restaurant,
                    selected=selected,
                    status=exc.status,
                    error_msg=ERRORS.get(exc.code, ERRORS["invalid"])[idx],
                    form_values=payload if action == "save" else None,
                )
            selected = _load_detail(campaign.pk, restaurant=restaurant)
        return _render_dashboard(
            request,
            mode="owner",
            restaurant=restaurant,
            selected=selected,
            completed_msg=COMPLETED[action][idx],
        )

    selected = None
    if "campaign_id" in request.GET:
        pk = _parse_uuid(request.GET.get("campaign_id", ""))
        if pk is None:
            return core.error("not_found", 404)
        selected = _load_detail(pk, restaurant=restaurant)
        if selected is None:
            return core.error("not_found", 404)
    return _render_dashboard(request, mode="owner", restaurant=restaurant, selected=selected)


def record_review(request, campaign, action, revision, reason):
    before = {"state": campaign.status, "revision": campaign.revision}
    review_campaign(request.identity, campaign, action, revision, reason)
    audit.record(
        request,
        f"promotion_{action}",
        restaurant_id=campaign.restaurant_id,
        before=before,
        after={"state": campaign.status, "revision": campaign.revision},
        reason=reason,
        status=200,
    )


@core.endpoint(method=("GET", "POST"), access="platform")
@transaction.atomic
def reviewer_dashboard(request):
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial
    idx = _locale(request)

    if request.method == "POST":
        if not request.POST:
            return core.error("invalid")
        raw_id, ok_id = _single(request.data, "campaign_id")
        action, ok_action = _single(request.data, "action")
        raw_rev, ok_rev = _single(request.data, "revision")
        reason, ok_reason = _single(request.data, "reason")
        pk = _parse_uuid(raw_id) if ok_id else None
        if pk is None:
            return core.error("not_found", 404)
        if not (ok_action and ok_rev and ok_reason):
            selected = _load_detail(pk)
            if selected is None:
                return core.error("not_found", 404)
            return _render_dashboard(
                request,
                mode="reviewer",
                selected=selected,
                status=400,
                error_msg=ERRORS["invalid"][idx],
            )
        revision = _parse_revision(raw_rev)

        with transaction.atomic():
            campaign = Campaign.objects.select_for_update().filter(pk=pk).first()
            if campaign is None:
                return core.error("not_found", 404)
            try:
                record_review(request, campaign, action, revision, reason)
            except PromotionError as exc:
                selected = _load_detail(campaign.pk)
                return _render_dashboard(
                    request,
                    mode="reviewer",
                    selected=selected,
                    status=exc.status,
                    error_msg=ERRORS.get(exc.code, ERRORS["invalid"])[idx],
                )
            selected = _load_detail(campaign.pk)
        return _render_dashboard(
            request,
            mode="reviewer",
            selected=selected,
            completed_msg=COMPLETED.get(action, COMPLETED["approve"])[idx],
        )

    selected = None
    if "campaign_id" in request.GET:
        pk = _parse_uuid(request.GET.get("campaign_id", ""))
        if pk is None:
            return core.error("not_found", 404)
        selected = _load_detail(pk)
        if selected is None:
            return core.error("not_found", 404)
    return _render_dashboard(request, mode="reviewer", selected=selected)


urlpatterns = [
    path("workspace/promotions/dashboard", owner_dashboard),
    path("staff/console/promotions", reviewer_dashboard),
]
