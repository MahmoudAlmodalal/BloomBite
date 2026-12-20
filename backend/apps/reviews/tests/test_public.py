from uuid import uuid4

import pytest
from django.test import Client
from django.urls import include, path
from django.utils import timezone

from apps.accounts.models import User
from apps.catalog.models import Restaurant
from apps.orders.models import Order
from apps.reviews.models import Review

PUBLIC_RATINGS = "/api/v1/account/public-ratings"
PUBLIC_REVIEWS = "/api/v1/account/public-reviews"

urlpatterns = [
    path("api/v1/", include("apps.reviews.public")),
]

pytestmark = pytest.mark.urls(__name__)

PRIVATE_KEYS = {
    "order",
    "order_id",
    "customer",
    "customer_id",
    "email",
    "phone",
    "name",
    "address",
    "destination",
    "notes",
    "submission_key",
    "reference",
    "status",
    "updated_at",
}


def _make_restaurant(slug, name_en, name_ar, *, is_visible=True, suspended=False, sort_order=0):
    return Restaurant.objects.create(
        slug=slug,
        name_en=name_en,
        name_ar=name_ar,
        description_en=f"{name_en} description",
        description_ar=f"وصف {name_ar}",
        is_visible=is_visible,
        suspended=suspended,
        sort_order=sort_order,
    )


def _make_user(email, *, phone="+970599000111", name="Private Customer"):
    return User.objects.create_user(
        email=email,
        password="secret password",
        is_verified=True,
        name=name,
        phone=phone,
    )


def _make_review(
    restaurant,
    customer,
    *,
    rating,
    text="",
    status=Review.Status.PUBLISHED,
    published_at=None,
):
    token = uuid4().hex
    order = Order.objects.create(
        customer=customer,
        restaurant=restaurant,
        submission_key=f"sub-{token}",
        request_fingerprint=token.ljust(64, "0")[:64],
        quote_digest=uuid4().hex + uuid4().hex,
        payment_method="cash_on_delivery",
        order_status="delivered",
        delivery_status="delivered",
        payment_status="paid",
        notes="PRIVATE_ORDER_NOTE_SECRET",
        restaurant_name={"en": restaurant.name_en, "ar": restaurant.name_ar},
        restaurant_slug=restaurant.slug,
        lines=[
            {
                "restaurant_id": str(restaurant.pk),
                "restaurant_slug": restaurant.slug,
                "item_id": str(uuid4()),
                "quantity": 1,
                "selections": [],
                "name": {"en": "Lentil Soup", "ar": "شوربة عدس"},
                "choice_names": [],
                "currency": "ILS",
                "amount": "51.25",
            }
        ],
        destination={
            "address_id": 1,
            "name": "Home",
            "address": "10 Olive Street Secret",
            "instructions": "PRIVATE_GATE_CODE_42",
            "latitude": "31.500000",
            "longitude": "34.500000",
        },
        fulfillment_mode="merchant",
        subtotal="51.25",
        fee="5.00",
        discount="0.00",
        total="56.25",
        minimum_subtotal="40.00",
        currency="ILS",
    )
    return Review.objects.create(
        order=order,
        customer=customer,
        restaurant=restaurant,
        rating=rating,
        text=text,
        status=status,
        published_at=published_at if published_at is not None else timezone.now(),
    )


def _zero_distribution():
    return {"1": 0, "2": 0, "3": 0, "4": 0, "5": 0}


@pytest.mark.django_db
def test_public_ratings_returns_zero_summaries_and_hides_private_restaurants():
    first = _make_restaurant("alpha-cafe", "Alpha Cafe", "مقهى ألفا", sort_order=1)
    second = _make_restaurant("beta-bistro", "Beta Bistro", "بيسترو بيتا", sort_order=2)
    _make_restaurant("hidden-spot", "Hidden Spot", "مخفي", is_visible=False, sort_order=3)
    _make_restaurant("suspended-spot", "Suspended Spot", "معلق", suspended=True, sort_order=4)

    resp = Client().get(PUBLIC_RATINGS)
    assert resp.status_code == 200, resp.content
    assert "no-store" in resp["Cache-Control"]
    assert resp.json() == {
        "items": [
            {
                "restaurant_id": str(first.pk),
                "slug": "alpha-cafe",
                "count": 0,
                "average": None,
                "distribution": _zero_distribution(),
            },
            {
                "restaurant_id": str(second.pk),
                "slug": "beta-bistro",
                "count": 0,
                "average": None,
                "distribution": _zero_distribution(),
            },
        ]
    }


@pytest.mark.django_db
def test_mixed_publication_states_multiple_restaurants_and_no_private_leakage():
    cafe = _make_restaurant("quote-cafe", "Quote Cafe", "مقهى", sort_order=1)
    ramen = _make_restaurant("samboro-ramen", "Samboro Ramen", "سامبورو رامن", sort_order=2)
    empty = _make_restaurant("quiet-bakery", "Quiet Bakery", "مخبز هادئ", sort_order=3)
    alice = _make_user("alice@example.test", phone="+970599111222", name="Alice Secret")
    bob = _make_user("bob@example.test", phone="+970599333444", name="Bob Secret")

    pub_five = _make_review(cafe, alice, rating=5, text="Crisp salad", status="published")
    pub_four_a = _make_review(cafe, bob, rating=4, text="Warm bread", status="published")
    pub_four_b = _make_review(cafe, alice, rating=4, text="Quick pickup", status="published")
    _make_review(cafe, bob, rating=1, text="HIDDEN_UNPUBLISHED_SECRET", status="hidden")
    _make_review(cafe, alice, rating=2, text="PENDING_UNPUBLISHED_SECRET", status="pending")
    _make_review(cafe, bob, rating=3, text="REMOVED_UNPUBLISHED_SECRET", status="removed")

    ramen_pub = _make_review(ramen, alice, rating=3, text="Savory broth", status="published")
    _make_review(ramen, bob, rating=5, text="RAMEN_MODERATION_SECRET", status="rejected")

    client = Client()
    listing = client.get(PUBLIC_RATINGS)
    assert listing.status_code == 200
    assert "no-store" in listing["Cache-Control"]
    # (5 + 4 + 4) / 3 = 4.333... -> 4.33
    cafe_summary = {
        "restaurant_id": str(cafe.pk),
        "slug": "quote-cafe",
        "count": 3,
        "average": 4.33,
        "distribution": {"1": 0, "2": 0, "3": 0, "4": 2, "5": 1},
    }
    ramen_summary = {
        "restaurant_id": str(ramen.pk),
        "slug": "samboro-ramen",
        "count": 1,
        "average": 3.0,
        "distribution": {"1": 0, "2": 0, "3": 1, "4": 0, "5": 0},
    }
    empty_summary = {
        "restaurant_id": str(empty.pk),
        "slug": "quiet-bakery",
        "count": 0,
        "average": None,
        "distribution": _zero_distribution(),
    }
    assert listing.json() == {"items": [cafe_summary, ramen_summary, empty_summary]}

    detail = client.get(PUBLIC_REVIEWS, {"slug": "quote-cafe"})
    assert detail.status_code == 200
    assert "no-store" in detail["Cache-Control"]
    body = detail.json()
    assert body["restaurant"] == {
        "id": str(cafe.pk),
        "slug": "quote-cafe",
        "name": {"ar": "مقهى", "en": "Quote Cafe"},
    }
    assert body["summary"] == cafe_summary
    assert body["filter"] == {"rating": None}
    assert body["filtered_count"] == 3
    returned_ids = [item["id"] for item in body["reviews"]]
    assert returned_ids == [str(pub_four_b.id), str(pub_four_a.id), str(pub_five.id)]

    for item in body["reviews"]:
        assert set(item.keys()) == {
            "id",
            "restaurant_id",
            "rating",
            "text",
            "published_at",
            "created_at",
        }
        assert not (set(item.keys()) & PRIVATE_KEYS)
        assert item["restaurant_id"] == str(cafe.pk)

    raw = detail.content.decode("utf-8")
    for secret in (
        "HIDDEN_UNPUBLISHED_SECRET",
        "PENDING_UNPUBLISHED_SECRET",
        "REMOVED_UNPUBLISHED_SECRET",
        "RAMEN_MODERATION_SECRET",
        "alice@example.test",
        "bob@example.test",
        "+970599111222",
        "+970599333444",
        "Alice Secret",
        "Bob Secret",
        "PRIVATE_ORDER_NOTE_SECRET",
        "10 Olive Street Secret",
        "PRIVATE_GATE_CODE_42",
    ):
        assert secret not in raw

    ramen_detail = client.get(PUBLIC_REVIEWS, {"restaurant_id": str(ramen.pk)})
    assert ramen_detail.status_code == 200
    ramen_body = ramen_detail.json()
    assert ramen_body["summary"] == ramen_summary
    assert [item["id"] for item in ramen_body["reviews"]] == [str(ramen_pub.id)]

    empty_detail = client.get(PUBLIC_REVIEWS, {"slug": "quiet-bakery"})
    assert empty_detail.status_code == 200
    assert empty_detail.json()["summary"] == empty_summary
    assert empty_detail.json()["filtered_count"] == 0
    assert empty_detail.json()["reviews"] == []


@pytest.mark.django_db
def test_star_rating_filter_keeps_summary_consistent_and_returns_empty_state():
    cafe = _make_restaurant("filter-cafe", "Filter Cafe", "مقهى الفلتر")
    customer = _make_user("filter@example.test")
    five = _make_review(cafe, customer, rating=5, text="Outstanding", status="published")
    _make_review(cafe, customer, rating=4, text="Solid", status="published")
    _make_review(cafe, customer, rating=2, text="UNPUBLISHED_TWO_STAR", status="hidden")

    client = Client()
    filtered = client.get(PUBLIC_REVIEWS, {"slug": "filter-cafe", "rating": "5"})
    assert filtered.status_code == 200
    body = filtered.json()
    assert body["summary"] == {
        "restaurant_id": str(cafe.pk),
        "slug": "filter-cafe",
        "count": 2,
        "average": 4.5,
        "distribution": {"1": 0, "2": 0, "3": 0, "4": 1, "5": 1},
    }
    assert body["filter"] == {"rating": 5}
    assert body["filtered_count"] == 1
    assert [item["id"] for item in body["reviews"]] == [str(five.id)]

    empty_filter = client.get(PUBLIC_REVIEWS, {"slug": "filter-cafe", "rating": "2"})
    assert empty_filter.status_code == 200
    empty_body = empty_filter.json()
    assert empty_body["summary"] == body["summary"]
    assert empty_body["filter"] == {"rating": 2}
    assert empty_body["filtered_count"] == 0
    assert empty_body["reviews"] == []
    assert "UNPUBLISHED_TWO_STAR" not in empty_filter.content.decode("utf-8")


@pytest.mark.django_db
def test_publication_status_changes_update_public_counts_averages_and_results():
    cafe = _make_restaurant("status-cafe", "Status Cafe", "مقهى الحالة")
    customer = _make_user("status@example.test")
    high = _make_review(cafe, customer, rating=5, text="Great meal", status="published")
    low = _make_review(cafe, customer, rating=1, text="Cold arrival", status="published")

    client = Client()
    before_list = client.get(PUBLIC_RATINGS).json()["items"][0]
    before_detail = client.get(PUBLIC_REVIEWS, {"slug": "status-cafe"}).json()
    assert before_list == before_detail["summary"]
    assert before_list["count"] == 2
    assert before_list["average"] == 3.0

    # Hide the low review: summary and list reflect only the remaining published review.
    Review.objects.filter(pk=low.pk).update(status="hidden")
    after_hide_list = client.get(PUBLIC_RATINGS).json()["items"][0]
    after_hide_detail = client.get(PUBLIC_REVIEWS, {"slug": "status-cafe"})
    after_hide_body = after_hide_detail.json()
    assert after_hide_list == after_hide_body["summary"]
    assert after_hide_list == {
        "restaurant_id": str(cafe.pk),
        "slug": "status-cafe",
        "count": 1,
        "average": 5.0,
        "distribution": {"1": 0, "2": 0, "3": 0, "4": 0, "5": 1},
    }
    assert [item["id"] for item in after_hide_body["reviews"]] == [str(high.id)]
    assert "Cold arrival" not in after_hide_detail.content.decode("utf-8")

    # Hide the last published review: restaurant falls back to zero published reviews.
    Review.objects.filter(pk=high.pk).update(status="pending")
    zero_list = client.get(PUBLIC_RATINGS).json()["items"][0]
    zero_detail = client.get(PUBLIC_REVIEWS, {"slug": "status-cafe"})
    zero_body = zero_detail.json()
    assert zero_list == zero_body["summary"]
    assert zero_list["count"] == 0
    assert zero_list["average"] is None
    assert zero_body["reviews"] == []
    assert "Great meal" not in zero_detail.content.decode("utf-8")

    # Republish low review: updates immediately.
    Review.objects.filter(pk=low.pk).update(status="published")
    repub_list = client.get(PUBLIC_RATINGS).json()["items"][0]
    repub_body = client.get(PUBLIC_REVIEWS, {"slug": "status-cafe"}).json()
    assert repub_list == repub_body["summary"]
    assert repub_list["count"] == 1
    assert repub_list["average"] == 1.0
    assert [item["id"] for item in repub_body["reviews"]] == [str(low.id)]


@pytest.mark.django_db
def test_validation_visibility_and_method_errors():
    cafe = _make_restaurant("valid-cafe", "Valid Cafe", "مقهى صالح")
    _make_restaurant("private-cafe", "Private Cafe", "مقهى خاص", is_visible=False)
    _make_restaurant("paused-cafe", "Paused Cafe", "مقهى موقوف", suspended=True)

    client = Client()
    assert client.post(PUBLIC_RATINGS).status_code == 405
    assert client.post(PUBLIC_REVIEWS).status_code == 405

    for params in (
        {},
        {"slug": "valid-cafe", "restaurant_id": str(cafe.pk)},
        {"slug": "BAD_SLUG"},
        {"restaurant_id": "not-a-uuid"},
    ):
        resp = client.get(PUBLIC_REVIEWS, params)
        assert resp.status_code == 400, (params, resp.content)
        assert resp.json() == {"error": "invalid_restaurant"}

    assert client.get(f"{PUBLIC_REVIEWS}?slug=a&slug=b").status_code == 400

    for bad_rating in ("0", "6", "-1", "4.0", "five", ""):
        resp = client.get(PUBLIC_REVIEWS, {"slug": "valid-cafe", "rating": bad_rating})
        assert resp.status_code == 400, (bad_rating, resp.content)
        assert resp.json() == {"error": "invalid_rating"}

    assert client.get(f"{PUBLIC_REVIEWS}?slug=valid-cafe&rating=4&rating=5").status_code == 400

    for missing in ("nonexistent", "private-cafe", "paused-cafe"):
        resp = client.get(PUBLIC_REVIEWS, {"slug": missing})
        assert resp.status_code == 404, (missing, resp.content)
        assert resp.json() == {"error": "restaurant_not_found"}

    missing_uuid = client.get(PUBLIC_REVIEWS, {"restaurant_id": str(uuid4())})
    assert missing_uuid.status_code == 404
    assert missing_uuid.json() == {"error": "restaurant_not_found"}

    # Requests carrying an invalid bearer token remain publicly readable.
    anon_with_bad_header = client.get(
        PUBLIC_REVIEWS,
        {"slug": "valid-cafe"},
        HTTP_AUTHORIZATION="Bearer stale-token",
    )
    assert anon_with_bad_header.status_code == 200
