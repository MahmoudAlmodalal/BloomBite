from datetime import timedelta

import pytest
from django.utils import timezone

from apps.promotions.models import Campaign, CampaignVersion

from .support import make_item, make_restaurant, offer, post_offer, workspace_client

pytestmark = pytest.mark.django_db

URL = "/api/v1/workspace/promotions"


@pytest.mark.parametrize(
    "overrides",
    [
        {"platform_funding_percent": "40.00", "restaurant_funding_percent": "50.00"},
        {"platform_funding_percent": "40.00", "restaurant_funding_percent": ""},
        {"platform_funding_percent": "-10.00", "restaurant_funding_percent": "110.00"},
        {"benefit_type": "percentage", "benefit_value": "20.00", "benefit_cap": ""},
        {"benefit_type": "percentage", "benefit_value": "150.00", "benefit_cap": "10.00"},
        {"benefit_type": "percentage", "benefit_value": "20.00", "benefit_cap": "600.00"},
        {"benefit_type": "fixed", "benefit_value": "600.00"},
        {"benefit_type": "fixed", "benefit_value": "10.00", "benefit_cap": "5.00"},
        {"benefit_value": "0.00"},
        {"benefit_type": "buy_one_get_one"},
        {"min_spend": "-1.00"},
        {"currency": "USD"},
        {"currency": "ils"},
        {"title_en": "   "},
        {"terms_ar": ""},
        {"max_uses": "0"},
        {"max_uses": "1", "per_account_limit": "2"},
        {"active_from": (timezone.now() + timedelta(days=8)).isoformat()},
        {"active_until": "not-a-date"},
        {"active_until": timezone.localtime(timezone.now()).replace(tzinfo=None).isoformat()},
        {"code": "no spaces allowed"},
        {"code": "ab"},
        {"eligible_restaurant_ids": ["not-a-uuid"]},
        {"eligible_item_ids": ["not-a-uuid"]},
        {"platform_funding_percent": "40.004", "restaurant_funding_percent": "59.996"},
    ],
    ids=lambda item: ",".join(f"{key}={value}" for key, value in item.items())[:60],
)
def test_inconsistent_or_incomplete_offer_configuration_is_rejected(overrides):
    restaurant = make_restaurant("alpha")
    owner, _, grant = workspace_client(restaurant=restaurant)
    response = post_offer(owner, grant, offer(**overrides))
    assert response.status_code == 400, response.content
    assert response.json() == {"error": "invalid_promotion"}
    assert Campaign.objects.count() == 0
    assert CampaignVersion.objects.count() == 0


def test_foreign_restaurant_and_item_targets_are_rejected():
    alpha = make_restaurant("alpha")
    beta = make_restaurant("beta")
    beta_item = make_item(beta)
    owner, _, grant = workspace_client(restaurant=alpha)

    foreign_restaurant = post_offer(owner, grant, offer(eligible_restaurant_ids=[str(beta.pk)]))
    assert foreign_restaurant.status_code == 400
    foreign_item = post_offer(owner, grant, offer(eligible_item_ids=[str(beta_item.pk)]))
    assert foreign_item.status_code == 400
    assert Campaign.objects.count() == 0


def test_owner_can_manage_multiple_restaurants_and_target_owned_item():
    alpha = make_restaurant("alpha")
    beta = make_restaurant("beta")
    item = make_item(beta)
    owner, user, grant = workspace_client(restaurant=alpha)
    second = user.grants.create(role="restaurant", restaurant=beta, member_role="owner")

    created = post_offer(
        owner,
        grant,
        offer(
            code="MULTI",
            eligible_restaurant_ids=[str(alpha.pk), str(beta.pk)],
            eligible_item_ids=[str(item.pk)],
        ),
    )
    assert created.status_code == 200, created.content
    version = created.json()["version"]
    assert sorted(version["eligible_restaurant_ids"]) == sorted([str(alpha.pk), str(beta.pk)])
    assert version["eligible_item_ids"] == [str(item.pk)]
    second.active = False
    second.save(update_fields=["active"])
    response = post_offer(
        owner,
        grant,
        {},
        action="submit",
        campaign_id=created.json()["id"],
        revision=created.json()["revision"],
    )
    assert response.status_code == 403
    assert owner.get(URL, {"grant_id": grant.pk}).json()["campaigns"][0]["status"] == "draft"


def test_invalid_save_keeps_the_previous_draft_unchanged():
    restaurant = make_restaurant("alpha")
    owner, _, grant = workspace_client(restaurant=restaurant)
    created = post_offer(owner, grant, offer())
    assert created.status_code == 200
    body = created.json()

    invalid = post_offer(
        owner,
        grant,
        offer(budget="1.00", benefit_value="10.00"),
        action="save",
        campaign_id=body["id"],
        revision=body["revision"],
    )
    assert invalid.status_code == 400
    campaign = Campaign.objects.get(pk=body["id"])
    assert campaign.revision == 1
    assert campaign.versions.get().budget == 500
    assert campaign.versions.get().benefit_value == 10


def test_capped_percentage_offer_is_accepted():
    restaurant = make_restaurant("alpha")
    owner, _, grant = workspace_client(restaurant=restaurant)
    created = post_offer(
        owner,
        grant,
        offer(
            code="PCT20",
            benefit_type="percentage",
            benefit_value="20.00",
            benefit_cap="30.00",
            budget="300.00",
        ),
    )
    assert created.status_code == 200, created.content
    version = created.json()["version"]
    assert version["benefit_type"] == "percentage"
    assert version["benefit_cap"] == "30.00"


def test_expired_paused_offer_cannot_be_resumed():
    from apps.promotions.services import PromotionError, review_campaign

    restaurant = make_restaurant("alpha")
    owner, user, grant = workspace_client(restaurant=restaurant)
    created = post_offer(owner, grant, offer())
    assert created.status_code == 200
    campaign = Campaign.objects.get(pk=created.json()["id"])
    version = campaign.versions.get()
    now = timezone.now()
    # Set window to the past via queryset update to simulate a previously approved offer that expired.
    CampaignVersion.objects.filter(pk=version.pk).update(
        status=CampaignVersion.Status.APPROVED,
        active_from=now - timedelta(days=5),
        active_until=now - timedelta(hours=1),
    )
    campaign.active_version = version
    campaign.status = Campaign.Status.PAUSED
    campaign.save(update_fields=["active_version", "status"])

    with pytest.raises(PromotionError) as exc_info:
        review_campaign(user, campaign, "resume", campaign.revision)
    assert exc_info.value.code == "invalid_promotion"
    assert exc_info.value.status == 400
    campaign.refresh_from_db()
    assert campaign.status == Campaign.Status.PAUSED
