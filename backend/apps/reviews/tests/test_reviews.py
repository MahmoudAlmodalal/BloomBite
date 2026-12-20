from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from uuid import uuid4

import pytest
from django.db import IntegrityError, close_old_connections, transaction
from django.test import Client
from django.urls import include, path
from django.utils import timezone

from apps.accounts.models import LoginSession, User
from apps.catalog.models import Restaurant
from apps.orders.models import Order
from apps.reviews.models import Review

REVIEWS = "/api/v1/account/reviews"

urlpatterns = [
    path("api/v1/", include("apps.accounts.urls")),
    path("api/v1/", include("apps.reviews.urls")),
]

pytestmark = pytest.mark.urls(__name__)


@pytest.fixture(autouse=True)
def _fast_hashers(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]


def _make_restaurant(slug="review-kitchen", name_en="Review Kitchen", name_ar="مطبخ التقييم"):
    return Restaurant.objects.create(
        slug=slug,
        name_en=name_en,
        name_ar=name_ar,
        description_en="Test restaurant",
        description_ar="وصف تجريبي",
    )


def _make_user(email, password="secret password"):
    return User.objects.create_user(email=email, password=password, is_verified=True)


def _native_client(user, grant=None, password="secret password"):
    client = Client()
    resp = client.post(
        "/api/v1/auth/native-login",
        {"email": user.email, "password": password},
        content_type="application/json",
    )
    assert resp.status_code == 200, resp.content
    headers = {"HTTP_AUTHORIZATION": f"Bearer {resp.json()['token']}"}
    if grant is not None and resp.json()["grant_id"] != grant.pk:
        sel = client.post(
            "/api/v1/workspace/select",
            {"grant_id": grant.pk},
            content_type="application/json",
            **headers,
        )
        assert sel.status_code == 200, sel.content
    return client, headers


def _post_json(client, url, payload, headers=None):
    return client.post(url, payload, content_type="application/json", **(headers or {}))


def _make_order(
    customer,
    restaurant,
    *,
    order_status="delivered",
    delivery_status="delivered",
    payment_status="paid",
):
    token = uuid4().hex
    return Order.objects.create(
        customer=customer,
        restaurant=restaurant,
        submission_key=f"sub-{token}",
        request_fingerprint=token.ljust(64, "0")[:64],
        quote_digest=uuid4().hex + uuid4().hex,
        payment_method="cash_on_delivery",
        order_status=order_status,
        delivery_status=delivery_status,
        payment_status=payment_status,
        notes="",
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
            "address": "10 Olive Street",
            "instructions": "",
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


@pytest.mark.django_db
def test_customer_can_submit_published_review_for_delivered_order():
    restaurant = _make_restaurant("delivered-spot")
    customer = _make_user("buyer@example.test")
    customer.grants.create(role="customer")
    order = _make_order(customer, restaurant)
    client, headers = _native_client(customer)

    resp = _post_json(
        client,
        REVIEWS,
        {"order_id": str(order.id), "rating": 4, "text": "  Hot and fresh!  "},
        headers,
    )
    assert resp.status_code == 201, resp.content
    assert "no-store" in resp["Cache-Control"]
    body = resp.json()["review"]
    assert body["order_id"] == str(order.id)
    assert body["customer_id"] == customer.pk
    assert body["restaurant_id"] == str(restaurant.pk)
    assert body["rating"] == 4
    assert body["text"] == "Hot and fresh!"
    assert body["status"] == "published"
    assert body["published_at"] is not None

    saved = Review.objects.get(order=order)
    assert saved.restaurant_id == restaurant.pk
    assert saved.customer_id == customer.pk
    assert saved.status == Review.Status.PUBLISHED


@pytest.mark.django_db
@pytest.mark.parametrize(
    "order_status,delivery_status",
    [
        ("awaiting_payment", "pending"),
        ("awaiting_acceptance", "pending"),
        ("accepted", "pending"),
        ("preparing", "assigned"),
        ("ready", "assigned"),
        ("delivery_review", "picked_up"),
        ("out_for_delivery", "picked_up"),
        ("failed", "failed"),
        ("rejected", "cancelled"),
        ("cancelled", "cancelled"),
        ("expired", "cancelled"),
        ("delivered", "picked_up"),
    ],
)
def test_rejects_cancelled_and_incomplete_orders(order_status, delivery_status):
    slug = f"ineligible-{order_status}-{delivery_status}".replace("_", "-")
    restaurant = _make_restaurant(slug)
    customer = _make_user("ineligible@example.test")
    customer.grants.create(role="customer")
    order = _make_order(
        customer,
        restaurant,
        order_status=order_status,
        delivery_status=delivery_status,
        payment_status="cash_due",
    )
    client, headers = _native_client(customer)

    resp = _post_json(client, REVIEWS, {"order_id": str(order.id), "rating": 5}, headers)
    assert resp.status_code == 409, resp.content
    assert resp.json() == {"error": "order_not_delivered", "order_status": order_status}
    assert "no-store" in resp["Cache-Control"]
    assert not Review.objects.filter(order=order).exists()


@pytest.mark.django_db
def test_rejects_foreign_missing_unauthenticated_and_non_customer_submissions():
    restaurant = _make_restaurant("ownership-spot")
    alice = _make_user("alice@example.test")
    alice.grants.create(role="customer")
    bob = _make_user("bob@example.test")
    bob.grants.create(role="customer")
    staff = _make_user("staff@example.test")
    staff_grant = staff.grants.create(role="restaurant", restaurant=restaurant, member_role="owner")
    alice_order = _make_order(alice, restaurant)

    anon = Client()
    assert (
        _post_json(anon, REVIEWS, {"order_id": str(alice_order.id), "rating": 5}).status_code == 401
    )

    staff_client, staff_headers = _native_client(staff, grant=staff_grant)
    assert (
        _post_json(
            staff_client,
            REVIEWS,
            {"order_id": str(alice_order.id), "rating": 5},
            staff_headers,
        ).status_code
        == 403
    )

    bob_client, bob_headers = _native_client(bob)
    foreign = _post_json(
        bob_client, REVIEWS, {"order_id": str(alice_order.id), "rating": 5}, bob_headers
    )
    assert foreign.status_code == 404
    assert foreign.json() == {"error": "order_not_found"}

    missing = _post_json(bob_client, REVIEWS, {"order_id": str(uuid4()), "rating": 5}, bob_headers)
    assert missing.status_code == 404
    assert missing.json() == {"error": "order_not_found"}

    alice_client, alice_headers = _native_client(alice)
    LoginSession.objects.filter(user=alice).update(expires_at=timezone.now() - timedelta(seconds=1))
    expired = _post_json(
        alice_client, REVIEWS, {"order_id": str(alice_order.id), "rating": 5}, alice_headers
    )
    assert expired.status_code == 401
    assert Review.objects.count() == 0


@pytest.mark.django_db
@pytest.mark.parametrize("bad_rating", [0, 6, -1, 3.5, 3.0, "5", True, False, None, []])
def test_rejects_invalid_ratings(bad_rating):
    restaurant = _make_restaurant("bad-rating-spot")
    customer = _make_user("rating@example.test")
    customer.grants.create(role="customer")
    order = _make_order(customer, restaurant)
    client, headers = _native_client(customer)

    resp = _post_json(client, REVIEWS, {"order_id": str(order.id), "rating": bad_rating}, headers)
    assert resp.status_code == 400, (bad_rating, resp.content)
    assert resp.json() == {"error": "invalid_rating"}
    assert not Review.objects.filter(order=order).exists()


@pytest.mark.django_db
@pytest.mark.parametrize("text_payload", [{}, {"text": ""}, {"text": "   "}, {"text": None}])
def test_accepts_text_free_submissions_and_valid_rating_bounds(text_payload):
    restaurant = _make_restaurant("text-free-spot")
    customer = _make_user("textfree@example.test")
    customer.grants.create(role="customer")
    order = _make_order(customer, restaurant)
    client, headers = _native_client(customer)

    rating = 1 if text_payload == {} else 5
    resp = _post_json(
        client, REVIEWS, {"order_id": str(order.id), "rating": rating, **text_payload}, headers
    )
    assert resp.status_code == 201, resp.content
    review = resp.json()["review"]
    assert review["rating"] == rating
    assert review["text"] == ""
    assert review["status"] == "published"


@pytest.mark.django_db
def test_rejects_invalid_payload_extra_fields_and_invalid_text_or_order_id():
    restaurant = _make_restaurant("strict-payload-spot")
    other_restaurant = _make_restaurant("other-spot")
    customer = _make_user("strict@example.test")
    customer.grants.create(role="customer")
    order = _make_order(customer, restaurant)
    client, headers = _native_client(customer)

    for extra in (
        {"restaurant_id": str(other_restaurant.id)},
        {"customer_id": customer.pk},
        {"status": "hidden"},
        {"published_at": "2020-01-01T00:00:00Z"},
    ):
        resp = _post_json(
            client, REVIEWS, {"order_id": str(order.id), "rating": 5, **extra}, headers
        )
        assert resp.status_code == 400, (extra, resp.content)
        assert resp.json() == {"error": "invalid_payload"}

    missing_rating = _post_json(client, REVIEWS, {"order_id": str(order.id)}, headers)
    assert missing_rating.status_code == 400
    assert missing_rating.json() == {"error": "invalid_rating"}

    for bad_order_id in (None, "", "not-a-uuid", 123, order.id.hex):
        resp = _post_json(client, REVIEWS, {"order_id": bad_order_id, "rating": 5}, headers)
        assert resp.status_code == 400, (bad_order_id, resp.content)
        assert resp.json() == {"error": "invalid_order_id"}

    for bad_text in (123, True, ["good"], {}, "x" * 1001):
        resp = _post_json(
            client, REVIEWS, {"order_id": str(order.id), "rating": 5, "text": bad_text}, headers
        )
        assert resp.status_code == 400, (type(bad_text), resp.content)
        assert resp.json() == {"error": "invalid_text"}

    form_resp = client.post(REVIEWS, {"order_id": str(order.id), "rating": "5"}, **headers)
    assert form_resp.status_code == 400
    assert form_resp.json() == {"error": "invalid_payload"}
    assert not Review.objects.filter(order=order).exists()


@pytest.mark.django_db
@pytest.mark.parametrize("bad_rating", [0, 6])
def test_db_check_constraint_enforces_rating_range(bad_rating):
    restaurant = _make_restaurant("db-check-spot")
    customer = _make_user("dbcheck@example.test")
    order = _make_order(customer, restaurant)
    with pytest.raises(IntegrityError), transaction.atomic():
        Review.objects.create(
            order=order, customer=customer, restaurant=restaurant, rating=bad_rating
        )


@pytest.mark.django_db
def test_duplicate_review_retry_returns_409_with_existing_submission():
    restaurant = _make_restaurant("dup-spot")
    customer = _make_user("dup@example.test")
    customer.grants.create(role="customer")
    order = _make_order(customer, restaurant)
    client, headers = _native_client(customer)

    first = _post_json(
        client, REVIEWS, {"order_id": str(order.id), "rating": 5, "text": "Great"}, headers
    )
    assert first.status_code == 201
    created = first.json()["review"]

    retry = _post_json(
        client, REVIEWS, {"order_id": str(order.id), "rating": 1, "text": "Overwrite"}, headers
    )
    assert retry.status_code == 409, retry.content
    assert retry.json() == {"error": "review_exists", "review": created}
    assert Review.objects.filter(order=order).count() == 1
    saved = Review.objects.get(order=order)
    assert saved.rating == 5
    assert saved.text == "Great"


@pytest.mark.django_db(transaction=True)
def test_concurrent_review_submissions_create_single_review():
    restaurant = _make_restaurant("race-review-spot")
    customer = _make_user("race@example.test")
    customer.grants.create(role="customer")
    order = _make_order(customer, restaurant)
    _, headers = _native_client(customer)

    barrier = Barrier(2, timeout=5)

    def submit(index):
        close_old_connections()
        try:
            client = Client()
            barrier.wait()
            resp = _post_json(
                client,
                REVIEWS,
                {"order_id": str(order.id), "rating": 4 if index == 0 else 2, "text": f"Try {index}"},
                headers,
            )
            return resp.status_code, resp.json()
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(submit, range(2)))

    statuses = sorted(status for status, _ in results)
    assert statuses == [201, 409], results
    winner = next(body["review"] for status, body in results if status == 201)
    loser = next(body for status, body in results if status == 409)
    assert loser == {"error": "review_exists", "review": winner}
    assert Review.objects.filter(order=order).count() == 1


@pytest.mark.django_db
def test_get_review_returns_eligibility_existing_submission_and_isolates_customers():
    restaurant = _make_restaurant("read-review-spot")
    alice = _make_user("read-alice@example.test")
    alice.grants.create(role="customer")
    bob = _make_user("read-bob@example.test")
    bob.grants.create(role="customer")
    staff = _make_user("read-staff@example.test")
    staff_grant = staff.grants.create(role="restaurant", restaurant=restaurant, member_role="owner")

    pending_order = _make_order(
        alice, restaurant, order_status="preparing", delivery_status="assigned"
    )
    delivered_order = _make_order(alice, restaurant)

    anon = Client()
    assert anon.get(f"{REVIEWS}?order_id={delivered_order.id}").status_code == 401

    staff_client, staff_headers = _native_client(staff, grant=staff_grant)
    assert (
        staff_client.get(f"{REVIEWS}?order_id={delivered_order.id}", **staff_headers).status_code
        == 403
    )

    alice_client, alice_headers = _native_client(alice)
    for bad_url in (
        REVIEWS,
        f"{REVIEWS}?order_id=invalid",
        f"{REVIEWS}?order_id={delivered_order.id}&order_id={pending_order.id}",
    ):
        bad = alice_client.get(bad_url, **alice_headers)
        assert bad.status_code == 400, (bad_url, bad.content)
        assert bad.json() == {"error": "invalid_order_id"}

    extra = alice_client.get(f"{REVIEWS}?order_id={delivered_order.id}&extra=1", **alice_headers)
    assert extra.status_code == 400
    assert extra.json() == {"error": "invalid_payload"}

    pending_resp = alice_client.get(f"{REVIEWS}?order_id={pending_order.id}", **alice_headers)
    assert pending_resp.status_code == 200
    assert "no-store" in pending_resp["Cache-Control"]
    assert pending_resp.json() == {
        "order_id": str(pending_order.id),
        "restaurant_id": str(restaurant.id),
        "eligible": False,
        "review": None,
    }

    eligible_resp = alice_client.get(f"{REVIEWS}?order_id={delivered_order.id}", **alice_headers)
    assert eligible_resp.status_code == 200
    assert eligible_resp.json() == {
        "order_id": str(delivered_order.id),
        "restaurant_id": str(restaurant.id),
        "eligible": True,
        "review": None,
    }

    created = _post_json(
        alice_client,
        REVIEWS,
        {"order_id": str(delivered_order.id), "rating": 5, "text": "Excellent"},
        alice_headers,
    ).json()["review"]

    existing_resp = alice_client.get(f"{REVIEWS}?order_id={delivered_order.id}", **alice_headers)
    assert existing_resp.status_code == 200
    assert existing_resp.json() == {
        "order_id": str(delivered_order.id),
        "restaurant_id": str(restaurant.id),
        "eligible": False,
        "review": created,
    }

    bob_client, bob_headers = _native_client(bob)
    foreign = bob_client.get(f"{REVIEWS}?order_id={delivered_order.id}", **bob_headers)
    assert foreign.status_code == 404
    assert foreign.json() == {"error": "order_not_found"}
    missing = bob_client.get(f"{REVIEWS}?order_id={uuid4()}", **bob_headers)
    assert missing.status_code == 404
    assert missing.json() == {"error": "order_not_found"}


@pytest.mark.django_db
def test_web_cookie_session_requires_csrf_for_review_submission():
    restaurant = _make_restaurant("csrf-spot")
    customer = _make_user("csrf@example.test")
    customer.grants.create(role="customer")
    order = _make_order(customer, restaurant)

    client = Client(enforce_csrf_checks=True)
    token = client.get("/api/v1/auth/csrf").json()["csrfToken"]
    login = client.post(
        "/api/v1/auth/login",
        {"email": customer.email, "password": "secret password"},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=token,
    )
    assert login.status_code == 200, login.content

    no_csrf = client.post(
        REVIEWS, {"order_id": str(order.id), "rating": 5}, content_type="application/json"
    )
    assert no_csrf.status_code == 403
    assert not Review.objects.filter(order=order).exists()

    fresh_token = client.get("/api/v1/auth/csrf").json()["csrfToken"]
    created = client.post(
        REVIEWS,
        {"order_id": str(order.id), "rating": 5, "text": "Solid"},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=fresh_token,
    )
    assert created.status_code == 201, created.content
    assert created.json()["review"]["status"] == "published"
