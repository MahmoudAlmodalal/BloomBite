from datetime import timedelta

import pytest
from django.test import Client, override_settings
from django.utils import timezone

from apps.accounts.models import OperatorEvent
from apps.promotions.eligibility import live_campaigns, promotions_enabled
from apps.promotions.models import Campaign, CampaignEvent, CampaignVersion

from .support import (
    login,
    make_item,
    make_restaurant,
    make_user,
    offer,
    post_offer,
    reviewer_client,
    workspace_client,
)

pytestmark = pytest.mark.django_db(transaction=True)

OWNER_URL = "/api/v1/workspace/promotions/dashboard"
REVIEWER_URL = "/api/v1/staff/console/promotions"


def _form(grant, payload, **extra):
    data = {"grant_id": str(grant.pk), **payload, **extra}
    return data


def test_dashboard_permissions_enforce_role_mfa_and_tenant_scope():
    alpha = make_restaurant("alpha")
    beta = make_restaurant("beta")

    assert Client().get(OWNER_URL).status_code == 401
    assert Client().get(REVIEWER_URL).status_code == 401

    customer = make_user("customer@example.test")
    customer_grant = customer.grants.create(role="customer")
    customer_client = Client()
    login(customer_client, customer.email)
    assert customer_client.get(OWNER_URL, {"grant_id": customer_grant.pk}).status_code == 403
    assert customer_client.get(REVIEWER_URL, {"grant_id": customer_grant.pk}).status_code == 403

    kitchen, _, kitchen_grant = workspace_client(restaurant=alpha, member_role="kitchen")
    assert kitchen.get(OWNER_URL, {"grant_id": kitchen_grant.pk}).status_code == 403
    assert kitchen.get(REVIEWER_URL, {"grant_id": kitchen_grant.pk}).status_code == 403

    manager, _, manager_grant = workspace_client(restaurant=alpha, member_role="manager")
    assert manager.get(OWNER_URL, {"grant_id": manager_grant.pk}).status_code == 403

    # Platform operator without operations/can_manage is denied.
    support_only, _, support_grant = reviewer_client(email="support@example.test", can_manage=False)
    support_grant.support = True
    support_grant.save(update_fields=["support"])
    assert support_only.get(REVIEWER_URL, {"grant_id": support_grant.pk}).status_code == 403

    # Platform operator with operations permission can access reviewer dashboard but not owner one.
    ops, _, ops_grant = reviewer_client(email="ops@example.test", can_manage=False)
    ops_grant.operations = True
    ops_grant.save(update_fields=["operations"])
    assert ops.get(REVIEWER_URL, {"grant_id": ops_grant.pk}).status_code == 200
    assert ops.get(OWNER_URL, {"grant_id": ops_grant.pk}).status_code == 403

    owner_a, _, grant_a = workspace_client(restaurant=alpha)
    owner_b, _, grant_b = workspace_client(restaurant=beta)
    assert owner_a.get(REVIEWER_URL, {"grant_id": grant_a.pk}).status_code == 403

    created = owner_a.post(OWNER_URL, _form(grant_a, offer(), action="create"))
    assert created.status_code == 200
    campaign = Campaign.objects.get(code="WELCOME10")

    # Cross-tenant owner cannot inspect or submit another restaurant's campaign.
    assert (
        owner_b.get(
            OWNER_URL, {"grant_id": grant_b.pk, "campaign_id": str(campaign.pk)}
        ).status_code
        == 404
    )
    assert (
        owner_b.post(
            OWNER_URL,
            _form(
                grant_b,
                {
                    "action": "submit",
                    "campaign_id": str(campaign.pk),
                    "revision": campaign.revision,
                },
            ),
        ).status_code
        == 404
    )


def test_owner_draft_submit_and_reviewer_approve_pause_resume_lifecycle():
    alpha = make_restaurant("alpha")
    item = make_item(alpha, name="Shawarma")
    owner, _, owner_grant = workspace_client(restaurant=alpha)
    reviewer, _, reviewer_grant = reviewer_client()

    # Dashboard shows live promotions disabled by default.
    initial = owner.get(OWNER_URL, {"grant_id": owner_grant.pk})
    assert initial.status_code == 200
    assert b"disabled" in initial.content.lower()
    assert promotions_enabled() is False

    # Owner creates a bilingual draft via dashboard form.
    created = owner.post(
        OWNER_URL,
        _form(
            owner_grant,
            offer(
                code="SAVE20",
                benefit_type="percentage",
                benefit_value="20.00",
                benefit_cap="25.00",
                budget="400.00",
                platform_funding_percent="30.00",
                restaurant_funding_percent="70.00",
                eligible_restaurant_ids=[str(alpha.pk)],
                eligible_item_ids=[str(item.pk)],
            ),
            action="create",
        ),
    )
    assert created.status_code == 200
    campaign = Campaign.objects.get(code="SAVE20")
    assert campaign.status == Campaign.Status.DRAFT
    assert b"SAVE20" in created.content
    assert b"Shawarma" in created.content
    assert b"30.00%" in created.content
    assert b"70.00%" in created.content

    # Invalid save keeps previous draft unchanged and renders 400 error banner.
    bad_save = owner.post(
        OWNER_URL,
        _form(
            owner_grant,
            offer(
                code="SAVE20",
                platform_funding_percent="30.00",
                restaurant_funding_percent="60.00",
            ),
            action="save",
            campaign_id=str(campaign.pk),
            revision=str(campaign.revision),
        ),
    )
    assert bad_save.status_code == 400
    assert b'role="alert"' in bad_save.content
    campaign.refresh_from_db()
    assert campaign.revision == 1

    # Owner submits draft for review.
    submitted = owner.post(
        OWNER_URL,
        _form(
            owner_grant,
            {
                "action": "submit",
                "campaign_id": str(campaign.pk),
                "revision": str(campaign.revision),
            },
        ),
    )
    assert submitted.status_code == 200
    campaign.refresh_from_db()
    assert campaign.status == Campaign.Status.SUBMITTED

    # Owner cannot edit while under review.
    blocked_edit = owner.post(
        OWNER_URL,
        _form(
            owner_grant,
            offer(code="SAVE20", terms_en="Sneaky bypass"),
            action="save",
            campaign_id=str(campaign.pk),
            revision=str(campaign.revision),
        ),
    )
    assert blocked_edit.status_code == 409
    assert campaign.versions.get().terms_en == "10 off orders over 50"

    # Reviewer sees the submission in queue and detail view.
    queue = reviewer.get(REVIEWER_URL, {"grant_id": reviewer_grant.pk, "status": "submitted"})
    assert queue.status_code == 200
    assert b"SAVE20" in queue.content
    detail = reviewer.get(
        REVIEWER_URL, {"grant_id": reviewer_grant.pk, "campaign_id": str(campaign.pk)}
    )
    assert detail.status_code == 200
    assert b"10 off orders over 50" in detail.content
    assert "خصم ١٠ على الطلبات فوق ٥٠".encode() in detail.content

    # Reviewer approves.
    approved = reviewer.post(
        REVIEWER_URL,
        _form(
            reviewer_grant,
            {
                "action": "approve",
                "campaign_id": str(campaign.pk),
                "revision": str(campaign.revision),
                "reason": "Funding verified",
            },
        ),
    )
    assert approved.status_code == 200
    campaign.refresh_from_db()
    assert campaign.status == Campaign.Status.APPROVED
    assert campaign.active_version_id is not None
    assert OperatorEvent.objects.filter(action="promotion_approve").exists()

    # Still excluded from live_campaigns while PROMOTIONS_ENABLED defaults to False.
    assert list(live_campaigns(restaurant=alpha)) == []
    with override_settings(PROMOTIONS_ENABLED=True):
        assert list(live_campaigns(restaurant=alpha, item=item)) == [campaign]

    # Reviewer pauses.
    paused = reviewer.post(
        REVIEWER_URL,
        _form(
            reviewer_grant,
            {
                "action": "pause",
                "campaign_id": str(campaign.pk),
                "revision": str(campaign.revision),
                "reason": "Temporary hold",
            },
        ),
    )
    assert paused.status_code == 200
    campaign.refresh_from_db()
    assert campaign.status == Campaign.Status.PAUSED
    with override_settings(PROMOTIONS_ENABLED=True):
        assert list(live_campaigns(restaurant=alpha)) == []

    # Reviewer resumes active non-expired campaign.
    resumed = reviewer.post(
        REVIEWER_URL,
        _form(
            reviewer_grant,
            {
                "action": "resume",
                "campaign_id": str(campaign.pk),
                "revision": str(campaign.revision),
                "reason": "Hold cleared",
            },
        ),
    )
    assert resumed.status_code == 200
    campaign.refresh_from_db()
    assert campaign.status == Campaign.Status.APPROVED
    with override_settings(PROMOTIONS_ENABLED=True):
        assert list(live_campaigns(restaurant=alpha)) == [campaign]

    assert set(campaign.events.values_list("action", flat=True)) == {
        CampaignEvent.Action.CREATED,
        CampaignEvent.Action.SUBMITTED,
        CampaignEvent.Action.APPROVED,
        CampaignEvent.Action.PAUSED,
        CampaignEvent.Action.RESUMED,
    }


def test_reviewer_reject_requires_reason_and_preserves_prior_approved_version():
    alpha = make_restaurant("alpha")
    owner, _, owner_grant = workspace_client(restaurant=alpha)
    reviewer, _, reviewer_grant = reviewer_client()

    created = post_offer(owner, owner_grant, offer(code="KEEPV1"))
    assert created.status_code == 200
    body = created.json()
    post_offer(
        owner,
        owner_grant,
        {},
        action="submit",
        campaign_id=body["id"],
        revision=body["revision"],
    )
    campaign = Campaign.objects.get(pk=body["id"])

    # Reject without reason fails with 400.
    missing_reason = reviewer.post(
        REVIEWER_URL,
        _form(
            reviewer_grant,
            {
                "action": "reject",
                "campaign_id": str(campaign.pk),
                "revision": str(campaign.revision),
                "reason": "   ",
            },
        ),
    )
    assert missing_reason.status_code == 400
    assert b'role="alert"' in missing_reason.content

    # Reject with reason succeeds.
    rejected = reviewer.post(
        REVIEWER_URL,
        _form(
            reviewer_grant,
            {
                "action": "reject",
                "campaign_id": str(campaign.pk),
                "revision": str(campaign.revision),
                "reason": "Terms need clarification",
            },
        ),
    )
    assert rejected.status_code == 200
    campaign.refresh_from_db()
    assert campaign.status == Campaign.Status.REJECTED

    # Owner revises and resubmits, reviewer approves v1 -> v2.
    saved = post_offer(
        owner,
        owner_grant,
        offer(code="KEEPV1", terms_en="Approved v2 terms"),
        action="save",
        campaign_id=str(campaign.pk),
        revision=campaign.revision,
    )
    assert saved.status_code == 200
    submitted = post_offer(
        owner,
        owner_grant,
        {},
        action="submit",
        campaign_id=str(campaign.pk),
        revision=saved.json()["revision"],
    )
    assert submitted.status_code == 200
    approved = reviewer.post(
        REVIEWER_URL,
        _form(
            reviewer_grant,
            {
                "action": "approve",
                "campaign_id": str(campaign.pk),
                "revision": str(submitted.json()["revision"]),
                "reason": "Looks good",
            },
        ),
    )
    assert approved.status_code == 200
    campaign.refresh_from_db()
    assert campaign.status == Campaign.Status.APPROVED
    active_v = campaign.active_version
    assert active_v.number == 2
    assert active_v.terms_en == "Approved v2 terms"

    # Owner submits v3; reviewer rejects v3; v2 stays active and immutable.
    v3_saved = post_offer(
        owner,
        owner_grant,
        offer(code="KEEPV1", terms_en="Rejected v3 terms"),
        action="save",
        campaign_id=str(campaign.pk),
        revision=campaign.revision,
    )
    v3_sub = post_offer(
        owner,
        owner_grant,
        {},
        action="submit",
        campaign_id=str(campaign.pk),
        revision=v3_saved.json()["revision"],
    )
    v3_rej = reviewer.post(
        REVIEWER_URL,
        _form(
            reviewer_grant,
            {
                "action": "reject",
                "campaign_id": str(campaign.pk),
                "revision": str(v3_sub.json()["revision"]),
                "reason": "Budget too high",
            },
        ),
    )
    assert v3_rej.status_code == 200
    campaign.refresh_from_db()
    assert campaign.status == Campaign.Status.APPROVED
    assert campaign.active_version_id == active_v.pk
    active_v.refresh_from_db()
    assert active_v.terms_en == "Approved v2 terms"
    assert campaign.versions.get(number=3).status == CampaignVersion.Status.REJECTED


def test_reviewer_cannot_approve_or_resume_expired_offer():
    alpha = make_restaurant("alpha")
    owner, _, owner_grant = workspace_client(restaurant=alpha)
    reviewer, _, reviewer_grant = reviewer_client()

    created = post_offer(owner, owner_grant, offer(code="EXPIRES1"))
    body = created.json()
    post_offer(
        owner,
        owner_grant,
        {},
        action="submit",
        campaign_id=body["id"],
        revision=body["revision"],
    )
    campaign = Campaign.objects.get(pk=body["id"])
    now = timezone.now()
    CampaignVersion.objects.filter(campaign=campaign).update(
        active_from=now - timedelta(days=5),
        active_until=now - timedelta(hours=1),
    )

    detail = reviewer.get(
        REVIEWER_URL, {"grant_id": reviewer_grant.pk, "campaign_id": str(campaign.pk)}
    )
    assert detail.status_code == 200
    assert b"Expired" in detail.content

    approve_expired = reviewer.post(
        REVIEWER_URL,
        _form(
            reviewer_grant,
            {
                "action": "approve",
                "campaign_id": str(campaign.pk),
                "revision": str(campaign.revision),
            },
        ),
    )
    assert approve_expired.status_code == 400
    campaign.refresh_from_db()
    assert campaign.status == Campaign.Status.SUBMITTED
    assert campaign.active_version_id is None

    # Simulate an expired paused campaign; dashboard omits Resume and POST rejects it.
    version = campaign.versions.get()
    CampaignVersion.objects.filter(pk=version.pk).update(status=CampaignVersion.Status.APPROVED)
    campaign.active_version = version
    campaign.status = Campaign.Status.PAUSED
    campaign.save(update_fields=["active_version", "status"])

    paused_detail = reviewer.get(
        REVIEWER_URL, {"grant_id": reviewer_grant.pk, "campaign_id": str(campaign.pk)}
    )
    assert paused_detail.status_code == 200
    assert b'value="resume"' not in paused_detail.content

    resume_expired = reviewer.post(
        REVIEWER_URL,
        _form(
            reviewer_grant,
            {
                "action": "resume",
                "campaign_id": str(campaign.pk),
                "revision": str(campaign.revision),
            },
        ),
    )
    assert resume_expired.status_code == 400
    campaign.refresh_from_db()
    assert campaign.status == Campaign.Status.PAUSED
    with override_settings(PROMOTIONS_ENABLED=True):
        assert list(live_campaigns(restaurant=alpha)) == []


def test_arabic_dashboard_renders_rtl():
    alpha = make_restaurant("alpha")
    owner, _, owner_grant = workspace_client(restaurant=alpha, language="ar")
    response = owner.get(OWNER_URL, {"grant_id": owner_grant.pk})
    assert response.status_code == 200
    assert b'dir="rtl"' in response.content
    assert "العروض الترويجية".encode() in response.content


def test_reviewer_stale_revision_is_rejected_without_state_change():
    alpha = make_restaurant("alpha")
    owner, _, owner_grant = workspace_client(restaurant=alpha)
    reviewer, _, reviewer_grant = reviewer_client()

    created = post_offer(owner, owner_grant, offer(code="STALE1"))
    body = created.json()
    submitted = post_offer(
        owner,
        owner_grant,
        {},
        action="submit",
        campaign_id=body["id"],
        revision=body["revision"],
    )
    assert submitted.status_code == 200
    campaign = Campaign.objects.get(pk=body["id"])

    stale = reviewer.post(
        REVIEWER_URL,
        _form(
            reviewer_grant,
            {
                "action": "approve",
                "campaign_id": str(campaign.pk),
                "revision": str(campaign.revision - 1),
            },
        ),
    )
    assert stale.status_code == 409
    assert b'role="alert"' in stale.content
    campaign.refresh_from_db()
    assert campaign.status == Campaign.Status.SUBMITTED
    assert campaign.active_version_id is None


def test_native_session_is_denied_on_html_dashboards():
    from .support import PASSWORD

    alpha = make_restaurant("alpha")
    owner_user = make_user("native-owner@example.test")
    owner_grant = owner_user.grants.create(role="restaurant", restaurant=alpha, member_role="owner")
    native = Client()
    auth = native.post(
        "/api/v1/auth/native-login",
        {"email": owner_user.email, "password": PASSWORD},
        content_type="application/json",
    )
    assert auth.status_code == 200
    token = auth.json()["token"]
    headers = {"HTTP_AUTHORIZATION": f"Bearer {token}"}
    assert (
        native.post(
            "/api/v1/workspace/select",
            {"grant_id": owner_grant.pk},
            content_type="application/json",
            **headers,
        ).status_code
        == 200
    )
    assert native.get(OWNER_URL, {"grant_id": owner_grant.pk}, **headers).status_code == 403
