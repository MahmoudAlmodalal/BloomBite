import pytest
from django.test import Client

from .support import (
    login,
    make_restaurant,
    make_user,
    offer,
    post_offer,
    workspace_client,
)

pytestmark = pytest.mark.django_db

URL = "/api/v1/workspace/promotions"


@pytest.mark.django_db(transaction=True)
def test_owners_can_only_draft_for_restaurants_they_manage():
    alpha = make_restaurant("alpha")
    beta = make_restaurant("beta")

    assert Client().post(URL, offer(), content_type="application/json").status_code == 401

    customer = make_user("customer@example.test")
    customer_grant = customer.grants.create(role="customer")
    customer_client = Client()
    login(customer_client, customer.email)
    assert post_offer(customer_client, customer_grant, offer()).status_code == 403

    kitchen, _, kitchen_grant = workspace_client(restaurant=alpha, member_role="kitchen")
    assert post_offer(kitchen, kitchen_grant, offer()).status_code == 403

    owner, _, owner_grant = workspace_client(restaurant=alpha, member_role="owner")
    created = post_offer(owner, owner_grant, offer())
    assert created.status_code == 200, created.content
    body = created.json()
    assert body["code"] == "WELCOME10"
    assert body["status"] == "draft"
    assert body["version"]["number"] == 1
    assert body["version"]["terms_en"] == "10 off orders over 50"

    listed = owner.get(URL, {"grant_id": owner_grant.pk})
    assert listed.status_code == 200
    assert [row["id"] for row in listed.json()["campaigns"]] == [body["id"]]

    # Another restaurant is not a legal eligible target for this owner.
    foreign = post_offer(
        owner,
        owner_grant,
        offer(code="FOREIGN", eligible_restaurant_ids=[str(beta.pk)]),
    )
    assert foreign.status_code == 400

    other, _, other_grant = workspace_client(restaurant=beta, member_role="owner")
    assert post_offer(other, other_grant, offer()).status_code == 409
    assert other.get(URL, {"grant_id": other_grant.pk}).json()["campaigns"] == []

    # Cross-tenant campaign ids must not be reachable, even with a valid grant.
    denied = other.post(
        URL,
        {
            "grant_id": other_grant.pk,
            "action": "submit",
            "campaign_id": body["id"],
            "revision": body["revision"],
        },
        content_type="application/json",
    )
    assert denied.status_code == 404


def test_submitting_a_revision_cannot_reactivate_a_paused_offer():
    from apps.promotions.models import Campaign, CampaignVersion

    restaurant = make_restaurant("paused")
    owner, _, grant = workspace_client(restaurant=restaurant)
    initial = post_offer(owner, grant, offer()).json()
    campaign = Campaign.objects.get(pk=initial["id"])
    version = campaign.versions.get()
    version.status = CampaignVersion.Status.APPROVED
    version.save()
    campaign.active_version = version
    campaign.status = Campaign.Status.PAUSED
    campaign.save()

    saved = post_offer(
        owner,
        grant,
        offer(terms_en="Updated terms"),
        action="save",
        campaign_id=initial["id"],
        revision=initial["revision"],
    )
    assert saved.status_code == 200
    submitted = post_offer(
        owner,
        grant,
        {},
        action="submit",
        campaign_id=initial["id"],
        revision=saved.json()["revision"],
    )
    assert submitted.status_code == 200
    assert submitted.json()["status"] == "submitted"
    assert submitted.json()["active_version_id"] is None
    assert submitted.json()["versions"][0]["terms_en"] == "10 off orders over 50"


def test_case_insensitive_duplicate_code_and_expired_submit_are_rejected():
    from datetime import timedelta

    from django.utils import timezone

    from apps.promotions.models import Campaign, CampaignVersion

    alpha = make_restaurant("alpha")
    beta = make_restaurant("beta")
    owner_a, _, grant_a = workspace_client(restaurant=alpha)
    owner_b, _, grant_b = workspace_client(restaurant=beta)

    created = post_offer(owner_a, grant_a, offer(code="Summer10"))
    assert created.status_code == 200

    dup = post_offer(owner_b, grant_b, offer(code="summer10"))
    assert dup.status_code == 409
    assert dup.json() == {"error": "code_taken"}

    campaign = Campaign.objects.get(pk=created.json()["id"])
    now = timezone.now()
    CampaignVersion.objects.filter(campaign=campaign).update(
        active_from=now - timedelta(days=5),
        active_until=now - timedelta(hours=1),
    )
    expired_submit = post_offer(
        owner_a,
        grant_a,
        {},
        action="submit",
        campaign_id=str(campaign.pk),
        revision=campaign.revision,
    )
    assert expired_submit.status_code == 400
    assert expired_submit.json() == {"error": "invalid_promotion"}
    campaign.refresh_from_db()
    assert campaign.status == Campaign.Status.DRAFT


def test_editing_approved_offer_creates_new_version_without_mutating_history():
    from apps.promotions.models import Campaign, CampaignVersion
    from apps.promotions.services import review_campaign

    alpha = make_restaurant("alpha")
    owner, _, grant = workspace_client(restaurant=alpha)
    reviewer = make_user("rev@example.test")

    created = post_offer(owner, grant, offer(code="LOCKV1", terms_en="Original approved terms"))
    assert created.status_code == 200
    body = created.json()
    submitted = post_offer(
        owner,
        grant,
        {},
        action="submit",
        campaign_id=body["id"],
        revision=body["revision"],
    )
    assert submitted.status_code == 200
    campaign = Campaign.objects.get(pk=body["id"])
    review_campaign(reviewer, campaign, "approve", submitted.json()["revision"], "ok")
    campaign.refresh_from_db()
    v1_id = campaign.active_version_id

    # Owner saves a revision -> creates draft v2, v1 stays approved and active.
    revised = post_offer(
        owner,
        grant,
        offer(code="LOCKV1", terms_en="New draft terms"),
        action="save",
        campaign_id=str(campaign.pk),
        revision=campaign.revision,
    )
    assert revised.status_code == 200
    assert revised.json()["status"] == "approved"
    assert revised.json()["active_version_id"] == str(v1_id)
    assert revised.json()["version"]["number"] == 2
    assert revised.json()["version"]["status"] == "draft"
    assert CampaignVersion.objects.get(pk=v1_id).terms_en == "Original approved terms"

    # Submitting v2 locks edits while under review.
    sub_v2 = post_offer(
        owner,
        grant,
        {},
        action="submit",
        campaign_id=str(campaign.pk),
        revision=revised.json()["revision"],
    )
    assert sub_v2.status_code == 200
    assert sub_v2.json()["status"] == "submitted"
    assert sub_v2.json()["active_version_id"] == str(v1_id)
    blocked = post_offer(
        owner,
        grant,
        offer(code="LOCKV1", terms_en="Bypass attempt"),
        action="save",
        campaign_id=str(campaign.pk),
        revision=sub_v2.json()["revision"],
    )
    assert blocked.status_code == 409
    assert CampaignVersion.objects.get(pk=v1_id).terms_en == "Original approved terms"
