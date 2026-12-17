import pytest

from ...services import onboarding
from .helpers import LIST, read

pytestmark = pytest.mark.django_db

FIELDS = {
    "name_ar": "مقهى",
    "name_en": "Cafe",
    "description_ar": "مشروبات",
    "description_en": "Drinks",
    "email": "barista@example.com",
    "phone": "+123456789",
}


def test_new_draft_stays_private(client):
    cafe = onboarding.create_restaurant("new-cafe")
    assert set(onboarding.profile_data(cafe)["warnings"]) == {
        "no_owner",
        "no_menu",
        "incomplete_profile",
        "ordering_unavailable",
        "unpublished",
    }
    assert read(client, LIST) == {"items": []}
    assert read(client, f"{LIST}/new-cafe", 404)["error"]["code"] == "restaurant_not_found"


def test_only_explicit_publication_exposes_the_approved_text(client):
    cafe = onboarding.create_restaurant("new-cafe")
    revision = onboarding.profile_data(cafe)["revision"]
    for action in ("save", "submit", "approve"):
        profile = onboarding.change_profile(
            cafe,
            action,
            revision,
            FIELDS if action == "save" else {},
            reason="Verified" if action == "approve" else "",
            actor_id=1,
        )
        revision = profile["revision"]
        assert read(client, LIST) == {"items": []}
        assert read(client, f"{LIST}/new-cafe", 404)["error"]["code"] == "restaurant_not_found"
    onboarding.change_profile(cafe, "publish", revision, {})
    (card,) = read(client, LIST)["items"]
    assert card["id"] == str(cafe.pk)
    assert card["name"] == {"ar": "مقهى", "en": "Cafe"}
    assert read(client, f"{LIST}/new-cafe") == {**card, "sections": []}


def test_suspend_and_restore_gate_both_reads_and_order_eligibility(client, seeded):
    before = read(client)
    revision = onboarding.profile_data(seeded)["revision"]
    paused = onboarding.change_profile(seeded, "suspend", revision, {}, reason="Review")
    assert read(client, LIST)["items"] == []
    assert read(client, f"{LIST}/samboro-ramen", 404)["error"]["code"] == "restaurant_not_found"
    assert not onboarding.ordering_eligible(seeded)
    onboarding.change_profile(seeded, "restore", paused["revision"], {}, reason="Cleared")
    assert read(client) == before
    assert onboarding.ordering_eligible(seeded)


def test_returned_edits_survive_and_never_leak_to_live_readers(client, seeded):
    before = read(client)
    draft = onboarding.change_profile(seeded, "save", 1, FIELDS)
    submitted = onboarding.change_profile(seeded, "submit", draft["revision"], {})
    returned = onboarding.change_profile(
        seeded, "return", submitted["revision"], {}, reason="Please fix the name", actor_id=2
    )
    revised = onboarding.change_profile(seeded, "save", returned["revision"], {"name_en": "Cafe 2"})
    assert revised["reason"] == "Please fix the name"
    assert revised["name_ar"] == "مقهى"
    assert read(client) == before
    resubmitted = onboarding.change_profile(seeded, "submit", revised["revision"], {})
    approved = onboarding.change_profile(
        seeded, "approve", resubmitted["revision"], {}, reason="Verified", actor_id=2
    )
    assert read(client) == before
    onboarding.change_profile(seeded, "publish", approved["revision"], {})
    after = read(client)
    assert after["name"] == {"ar": "مقهى", "en": "Cafe 2"}
    assert after["sections"] == before["sections"]


def test_unpublish_during_suspension_cancels_restoration(client, seeded):
    paused = onboarding.change_profile(seeded, "suspend", 1, {}, reason="Investigate")
    withdrawn = onboarding.change_profile(
        seeded, "unpublish", paused["revision"], {}, reason="Closed for summer"
    )
    onboarding.change_profile(seeded, "restore", withdrawn["revision"], {}, reason="Cleared")
    assert read(client, LIST)["items"] == []
    assert read(client, f"{LIST}/samboro-ramen", 404)["error"]["code"] == "restaurant_not_found"
    assert not onboarding.ordering_eligible(seeded)


def test_edit_invalidates_approval_without_replacing_the_live_snapshot(client, seeded):
    before = read(client)
    draft = onboarding.change_profile(seeded, "save", 1, FIELDS)
    submitted = onboarding.change_profile(seeded, "submit", draft["revision"], {})
    approved = onboarding.change_profile(
        seeded, "approve", submitted["revision"], {}, reason="Verified", actor_id=2
    )
    edited = onboarding.change_profile(seeded, "save", approved["revision"], {"name_en": "New"})
    for revision in (approved["revision"], edited["revision"]):
        with pytest.raises(onboarding.OnboardingError, match="stale_revision|invalid_transition"):
            onboarding.change_profile(seeded, "publish", revision, {})
    assert read(client) == before
