"""Browser-only promotion boards. Django controls campaign transitions and scope."""

from django.db import transaction
from django.http import JsonResponse

from apps.accounts import core

from . import dashboard
from .models import Campaign
from .monitor import _usage_row
from .services import PromotionError, create_campaign, save_draft, submit_campaign
from .views import TERM_KEYS, _parse_revision, _parse_uuid, _version_json


def _summary(campaign):
    version = campaign.latest_version
    return {
        "id": campaign.pk,
        "code": campaign.code,
        "restaurant": campaign.restaurant_title,
        "status": campaign.status,
        "status_label": campaign.status_label,
        "revision": campaign.revision,
        "expired": campaign.is_expired,
        "platform": str(version.platform_funding_percent) if version else "",
        "merchant": str(version.restaurant_funding_percent) if version else "",
    }


def _detail(campaign):
    return {
        **_summary(campaign),
        "can_resume": campaign.can_resume,
        "decision_reason": campaign.decision_reason,
        "active_version_id": campaign.active_version_id,
        "versions": [
            {
                **_version_json(version),
                "status_label": version.status_label,
                "reason": version.decision_reason,
                "restaurants": version.restaurant_names,
                "items": version.item_names,
            }
            for version in campaign.version_history
        ],
        "events": [
            {
                "created_at": event.created_at,
                "action": event.action_label,
                "from": event.from_label,
                "to": event.to_label,
                "reason": event.reason,
            }
            for event in campaign.event_history
        ],
    }


def _mutate(request, restaurant):
    data = request.data
    action = data.get("action")
    keys = {"grant_id", "action"}
    if restaurant and action == "create" and set(data) == keys | TERM_KEYS:
        return create_campaign(request.identity, restaurant, data)

    keys.update({"campaign_id", "revision"})
    if restaurant and action == "save":
        keys.update(TERM_KEYS)
    if not restaurant and "reason" in data:
        keys.add("reason")
    if set(data) != keys:
        raise PromotionError("invalid")
    pk = _parse_uuid(data["campaign_id"])
    revision = _parse_revision(data["revision"]) if type(data["revision"]) is int else None
    campaigns = Campaign.objects.select_for_update().filter(pk=pk)
    if restaurant:
        campaigns = campaigns.filter(restaurant=restaurant)
    campaign = campaigns.first()
    if not campaign:
        raise PromotionError("not_found", 404)
    if restaurant:
        if action == "save":
            return save_draft(request.identity, campaign, data, revision)
        if action == "submit":
            return submit_campaign(request.identity, campaign, revision)
    elif action in ("approve", "reject", "pause", "resume"):
        dashboard.record_review(request, campaign, action, revision, data.get("reason", ""))
        return campaign
    raise PromotionError("invalid")


def _board(request, *, owner):
    if request.login_session.native:
        return core.error("forbidden", 403)
    denied = core.require_scope(request, "owner" if owner else "operations")
    if denied is not None:
        return denied
    restaurant = request.login_session.grant.restaurant if owner else None
    query = request.GET
    if set(query) - {"grant_id", "campaign_id", "page", "status", "view"} or any(
        len(query.getlist(key)) != 1 for key in query
    ):
        return core.error("invalid")
    if query.get("view", "") not in ("", "usage"):
        return core.error("invalid")
    selected = None
    if request.method == "POST":
        if request.content_type != "application/json" or query:
            return core.error("invalid")
        try:
            campaign = _mutate(request, restaurant)
        except PromotionError as exc:
            return core.error(exc.code, exc.status)
        selected = dashboard._load_detail(campaign.pk, restaurant=restaurant)
    elif "campaign_id" in query:
        selected = dashboard._load_detail(_parse_uuid(query["campaign_id"]), restaurant=restaurant)
        if selected is None:
            return core.error("not_found", 404)

    context = dashboard.board_context(
        request, mode="owner" if owner else "reviewer", selected=selected, restaurant=restaurant
    )
    page = context["page"]
    usage = []
    if query.get("view") == "usage":
        usage = [
            _usage_row(c, language=request.identity.language)
            for c in ([selected] if selected else page)
        ]
    return JsonResponse(
        {
            "enabled": context["promotions_enabled"],
            "campaigns": [_summary(c) for c in page],
            "status": context["status_filter"],
            "statuses": [{"id": k, "label": v} for k, v in context["status_choices"]],
            "page": page.number,
            "pages": page.paginator.num_pages,
            "selected": _detail(selected) if selected else None,
            "usage": usage,
            "values": context.get("form_values"),
            "restaurants": [
                {"id": r.pk, "label": r.title} for r in context.get("managed_restaurants", [])
            ],
            "items": [
                {"id": i.pk, "label": f"{i.restaurant_title} · {i.title}"}
                for i in context.get("managed_items", [])
            ],
        }
    )


@core.endpoint(method=("GET", "POST"), access="restaurant", json_csrf=True)
@transaction.atomic
def owner_board(request):
    return _board(request, owner=True)


@core.endpoint(method=("GET", "POST"), access="platform", json_csrf=True)
@transaction.atomic
def staff_board(request):
    return _board(request, owner=False)
