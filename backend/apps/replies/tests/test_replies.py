from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from django.db import IntegrityError, close_old_connections, transaction
from django.db.migrations.loader import MigrationLoader
from django.test import Client
from django.urls import include, path
from django.utils import timezone

from apps.accounts.models import LoginSession, User
from apps.catalog.models import Restaurant
from apps.delivery.models import Driver
from apps.orders.models import Order
from apps.reviews.models import Review

WORKSPACE_REVIEWS = "/api/v1/workspace/reviews"
WORKSPACE_REPLIES = "/api/v1/workspace/review-replies"

urlpatterns = [
    path("api/v1/", include("apps.accounts.urls")),
    path("api/v1/", include("apps.replies.urls")),
]

pytestmark = pytest.mark.urls(__name__)


@pytest.fixture(autouse=True)
def _fast_hashers(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]


def _make_restaurant(slug="quote-cafe", name_en="Quote Cafe", name_ar="مقهى"):
    return Restaurant.objects.create(
        slug=slug,
        name_en=name_en,
        name_ar=name_ar,
        description_en=f"{name_en} description",
        description_ar=f"وصف {name_ar}",
        is_visible=True,
    )


def _make_user(email, password="secret password", **kwargs):
    return User.objects.create_user(
        email=email, password=password, is_verified=True, **kwargs
    )


def _make_review(
    restaurant,
    customer,
    *,
    rating=4,
    text="Hot soup and quick handoff",
    status=Review.Status.PUBLISHED,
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
        notes="PRIVATE_ORDER_NOTE",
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
            "instructions": "PRIVATE_GATE_CODE",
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
        published_at=timezone.now() if status == Review.Status.PUBLISHED else None,
    )


@pytest.mark.django_db
def test_model_o2o_reply_contract_and_migration_dependency():
    from apps.replies.models import ReviewReply

    loader = MigrationLoader(None, ignore_no_migrations=True)
    migration = loader.disk_migrations[("replies", "0001_initial")]
    assert ("reviews", "0001_initial") in migration.dependencies
    assert ("reviews", "0002_reviewphoto") not in migration.dependencies

    cafe = _make_restaurant()
    customer = _make_user("cust@example.test", name="Private Customer", phone="+970599000111")
    owner = _make_user("review-owner@example.test")
    review = _make_review(cafe, customer, rating=4, text="Warm bread")

    reply = ReviewReply.objects.create(
        review=review,
        restaurant=cafe,
        author=owner,
        text="Thank you for visiting Quote Cafe!",
    )
    reloaded = Review.objects.select_related("reply").get(pk=review.pk)
    assert reloaded.reply.pk == reply.pk
    assert reloaded.reply.text == "Thank you for visiting Quote Cafe!"
    assert reloaded.rating == 4
    assert reloaded.text == "Warm bread"

    with pytest.raises(IntegrityError), transaction.atomic():
        ReviewReply.objects.create(
            review=review,
            restaurant=cafe,
            author=owner,
            text="Duplicate reply",
        )

    other_review = _make_review(cafe, customer, rating=5, text="Great soup")
    with pytest.raises(IntegrityError), transaction.atomic():
        ReviewReply.objects.create(
            review=other_review,
            restaurant=cafe,
            author=owner,
            text="",
        )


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


@pytest.mark.django_db
def test_owner_boundaries_and_validation():
    from apps.replies.models import ReviewReply

    cafe = _make_restaurant("quote-cafe", "Quote Cafe", "مقهى")
    other = _make_restaurant("other-cafe", "Other Cafe", "مقهى آخر")
    customer = _make_user("cust@example.test")
    customer_grant = customer.grants.create(role="customer")
    owner = _make_user("review-owner@example.test")
    owner_grant = owner.grants.create(role="restaurant", restaurant=cafe, member_role="owner")
    other_owner = _make_user("other-owner@example.test")
    other_owner_grant = other_owner.grants.create(
        role="restaurant", restaurant=other, member_role="owner"
    )
    manager = _make_user("quote-manager@example.test")
    manager_grant = manager.grants.create(
        role="restaurant", restaurant=cafe, member_role="manager"
    )
    kitchen = _make_user("quote-kitchen@example.test")
    kitchen_grant = kitchen.grants.create(
        role="restaurant", restaurant=cafe, member_role="kitchen"
    )
    driver = _make_user("rider@example.test")
    driver_grant = driver.grants.create(role="driver")
    Driver.objects.create(grant=driver_grant, restaurant=None, approved=True, available=True)
    staff = _make_user("staff@example.test")
    staff_grant = staff.grants.create(role="platform", support=True)

    review = _make_review(cafe, customer, rating=4, text="Fresh pita")

    anon = Client()
    assert anon.get(WORKSPACE_REVIEWS, {"grant_id": owner_grant.pk}).status_code == 401
    assert (
        _post_json(
            anon,
            WORKSPACE_REPLIES,
            {"grant_id": owner_grant.pk, "review_id": str(review.pk), "text": "Hi"},
        ).status_code
        == 401
    )

    for user, grant in (
        (customer, customer_grant),
        (driver, driver_grant),
        (manager, manager_grant),
        (kitchen, kitchen_grant),
    ):
        client, headers = _native_client(user, grant)
        assert client.get(WORKSPACE_REVIEWS, {"grant_id": grant.pk}, **headers).status_code == 403
        assert (
            _post_json(
                client,
                WORKSPACE_REPLIES,
                {"grant_id": grant.pk, "review_id": str(review.pk), "text": "Blocked"},
                headers,
            ).status_code
            == 403
        )

    staff_client, staff_headers = _native_client(staff)
    LoginSession.objects.filter(user=staff).update(mfa_verified=True)
    sel = _post_json(
        staff_client, "/api/v1/workspace/select", {"grant_id": staff_grant.pk}, staff_headers
    )
    assert sel.status_code == 200, sel.content
    assert (
        staff_client.get(WORKSPACE_REVIEWS, {"grant_id": staff_grant.pk}, **staff_headers).status_code
        == 403
    )
    assert (
        _post_json(
            staff_client,
            WORKSPACE_REPLIES,
            {"grant_id": staff_grant.pk, "review_id": str(review.pk), "text": "Blocked"},
            staff_headers,
        ).status_code
        == 403
    )

    other_client, other_headers = _native_client(other_owner, other_owner_grant)
    other_listing = other_client.get(
        WORKSPACE_REVIEWS, {"grant_id": other_owner_grant.pk}, **other_headers
    )
    assert other_listing.status_code == 200
    assert other_listing.json()["reviews"] == []
    cross_post = _post_json(
        other_client,
        WORKSPACE_REPLIES,
        {"grant_id": other_owner_grant.pk, "review_id": str(review.pk), "text": "Wrong owner"},
        other_headers,
    )
    assert cross_post.status_code == 404
    assert cross_post.json() == {"error": "review_not_found"}

    owner_client, owner_headers = _native_client(owner, owner_grant)
    assert owner_client.post(WORKSPACE_REVIEWS, **owner_headers).status_code == 405
    assert owner_client.get(WORKSPACE_REPLIES, **owner_headers).status_code == 405

    # Missing, mismatched, or duplicate grant_id.
    assert owner_client.get(WORKSPACE_REVIEWS, **owner_headers).status_code == 403
    assert (
        owner_client.get(WORKSPACE_REVIEWS, {"grant_id": other_owner_grant.pk}, **owner_headers).status_code
        == 403
    )
    assert (
        owner_client.get(
            f"{WORKSPACE_REVIEWS}?grant_id={owner_grant.pk}&extra=1", **owner_headers
        ).status_code
        == 400
    )
    assert (
        owner_client.get(
            f"{WORKSPACE_REVIEWS}?grant_id={owner_grant.pk}&grant_id={owner_grant.pk}",
            **owner_headers,
        ).status_code
        == 400
    )

    # Validation checks on POST body and query string.
    assert (
        _post_json(
            owner_client,
            f"{WORKSPACE_REPLIES}?x=1",
            {"grant_id": owner_grant.pk, "review_id": str(review.pk), "text": "Thanks"},
            owner_headers,
        ).status_code
        == 400
    )
    assert (
        owner_client.post(
            WORKSPACE_REPLIES,
            {"grant_id": owner_grant.pk, "review_id": str(review.pk), "text": "Thanks"},
            **owner_headers,
        ).status_code
        == 400
    )
    for bad_payload, expected_error in (
        ({"grant_id": owner_grant.pk, "review_id": str(review.pk)}, "invalid_payload"),
        (
            {"grant_id": owner_grant.pk, "review_id": str(review.pk), "text": "Hi", "extra": 1},
            "invalid_payload",
        ),
        ({"grant_id": owner_grant.pk, "review_id": "not-a-uuid", "text": "Hi"}, "invalid_review_id"),
        ({"grant_id": owner_grant.pk, "review_id": str(review.pk), "text": ""}, "invalid_text"),
        ({"grant_id": owner_grant.pk, "review_id": str(review.pk), "text": "   \n "}, "invalid_text"),
        ({"grant_id": owner_grant.pk, "review_id": str(review.pk), "text": 123}, "invalid_text"),
        (
            {"grant_id": owner_grant.pk, "review_id": str(review.pk), "text": "a" * 1001},
            "invalid_text",
        ),
    ):
        resp = _post_json(owner_client, WORKSPACE_REPLIES, bad_payload, owner_headers)
        assert resp.status_code == 400, (bad_payload, resp.content)
        assert resp.json() == {"error": expected_error}

    missing_post = _post_json(
        owner_client,
        WORKSPACE_REPLIES,
        {"grant_id": owner_grant.pk, "review_id": str(uuid4()), "text": "Thanks"},
        owner_headers,
    )
    assert missing_post.status_code == 404
    assert missing_post.json() == {"error": "review_not_found"}

    # Revoked owner grant is rejected immediately.
    owner_grant.active = False
    owner_grant.save(update_fields=["active"])
    assert (
        owner_client.get(WORKSPACE_REVIEWS, {"grant_id": owner_grant.pk}, **owner_headers).status_code
        == 401
    )
    assert (
        _post_json(
            owner_client,
            WORKSPACE_REPLIES,
            {"grant_id": owner_grant.pk, "review_id": str(review.pk), "text": "Late"},
            owner_headers,
        ).status_code
        == 401
    )
    assert ReviewReply.objects.count() == 0


@pytest.mark.django_db
def test_submit_reply_preserves_review_and_attributes_restaurant_without_pii():
    cafe = _make_restaurant("quote-cafe", "Quote Cafe", "مقهى")
    customer = _make_user(
        "private-customer@example.test",
        name="Alice Secret",
        phone="+970599111222",
    )
    owner = _make_user(
        "review-owner@example.test",
        name="Owner Secret",
        phone="+970599333444",
    )
    owner_grant = owner.grants.create(role="restaurant", restaurant=cafe, member_role="owner")
    review = _make_review(cafe, customer, rating=4, text="Hot soup and quick handoff")

    client = Client(enforce_csrf_checks=True)
    csrf_resp = client.get("/api/v1/auth/csrf")
    assert csrf_resp.status_code == 200
    csrf_token = csrf_resp.json()["csrfToken"]
    login = client.post(
        "/api/v1/auth/login",
        {"email": owner.email, "password": "secret password"},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=csrf_token,
    )
    assert login.status_code == 200
    csrf_token = client.cookies["csrftoken"].value
    select = client.post(
        "/api/v1/workspace/select",
        {"grant_id": owner_grant.pk},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=csrf_token,
    )
    assert select.status_code == 200

    # Missing CSRF token on cookie session is rejected.
    blocked = _post_json(
        client,
        WORKSPACE_REPLIES,
        {"grant_id": owner_grant.pk, "review_id": str(review.pk), "text": "No CSRF"},
    )
    assert blocked.status_code == 403

    created = client.post(
        WORKSPACE_REPLIES,
        {
            "grant_id": owner_grant.pk,
            "review_id": str(review.pk),
            "text": "  Thank you for ordering from Quote Cafe!  ",
        },
        content_type="application/json",
        HTTP_X_CSRFTOKEN=csrf_token,
    )
    assert created.status_code == 201, created.content
    assert "no-store" in created["Cache-Control"]
    reply_body = created.json()["reply"]
    assert set(reply_body.keys()) == {
        "id",
        "review_id",
        "restaurant_id",
        "restaurant_name",
        "text",
        "created_at",
        "updated_at",
    }
    assert reply_body["review_id"] == str(review.pk)
    assert reply_body["restaurant_id"] == str(cafe.pk)
    assert reply_body["restaurant_name"] == {"ar": "مقهى", "en": "Quote Cafe"}
    assert reply_body["text"] == "Thank you for ordering from Quote Cafe!"

    listing = client.get(WORKSPACE_REVIEWS, {"grant_id": owner_grant.pk})
    assert listing.status_code == 200
    assert "no-store" in listing["Cache-Control"]
    body = listing.json()
    assert body["restaurant"] == {
        "id": str(cafe.pk),
        "slug": "quote-cafe",
        "name": {"ar": "مقهى", "en": "Quote Cafe"},
    }
    assert len(body["reviews"]) == 1
    item = body["reviews"][0]
    assert set(item.keys()) == {"id", "rating", "text", "published_at", "created_at", "reply"}
    assert item["id"] == str(review.pk)
    assert item["rating"] == 4
    assert item["text"] == "Hot soup and quick handoff"
    assert item["reply"] == reply_body

    for raw in (created.content.decode("utf-8"), listing.content.decode("utf-8")):
        for secret in (
            "private-customer@example.test",
            "Alice Secret",
            "+970599111222",
            "review-owner@example.test",
            "Owner Secret",
            "+970599333444",
            "PRIVATE_ORDER_NOTE",
            "10 Olive Street Secret",
            "PRIVATE_GATE_CODE",
            str(review.order_id),
        ):
            assert secret not in raw

    review.refresh_from_db()
    assert review.rating == 4
    assert review.text == "Hot soup and quick handoff"
    assert review.status == Review.Status.PUBLISHED


@pytest.mark.django_db
def test_retry_and_conflict_do_not_duplicate_reply():
    from apps.replies.models import ReviewReply

    cafe = _make_restaurant("quote-cafe", "Quote Cafe", "مقهى")
    customer = _make_user("cust@example.test")
    owner = _make_user("review-owner@example.test")
    owner_grant = owner.grants.create(role="restaurant", restaurant=cafe, member_role="owner")
    review = _make_review(cafe, customer, rating=5, text="Delicious")

    client, headers = _native_client(owner, owner_grant)
    first = _post_json(
        client,
        WORKSPACE_REPLIES,
        {"grant_id": owner_grant.pk, "review_id": str(review.pk), "text": "Glad you enjoyed it!"},
        headers,
    )
    assert first.status_code == 201
    first_reply = first.json()["reply"]

    retry = _post_json(
        client,
        WORKSPACE_REPLIES,
        {
            "grant_id": owner_grant.pk,
            "review_id": str(review.pk),
            "text": "  Glad you enjoyed it!  ",
        },
        headers,
    )
    assert retry.status_code == 200
    assert retry.json()["reply"] == first_reply
    assert ReviewReply.objects.count() == 1

    conflict = _post_json(
        client,
        WORKSPACE_REPLIES,
        {"grant_id": owner_grant.pk, "review_id": str(review.pk), "text": "Different reply text"},
        headers,
    )
    assert conflict.status_code == 409
    assert conflict.json() == {"error": "reply_exists", "reply": first_reply}
    assert ReviewReply.objects.count() == 1
    assert ReviewReply.objects.get().text == "Glad you enjoyed it!"


@pytest.mark.django_db(transaction=True)
def test_concurrent_retry_creates_single_reply():
    from apps.replies.models import ReviewReply

    cafe = _make_restaurant("quote-cafe", "Quote Cafe", "مقهى")
    customer = _make_user("cust@example.test")
    owner = _make_user("review-owner@example.test")
    owner_grant = owner.grants.create(role="restaurant", restaurant=cafe, member_role="owner")
    review = _make_review(cafe, customer, rating=5, text="Fast delivery")
    _, headers = _native_client(owner, owner_grant)
    barrier = Barrier(2)

    def attempt():
        close_old_connections()
        try:
            worker_client = Client()
            barrier.wait(timeout=5)
            return _post_json(
                worker_client,
                WORKSPACE_REPLIES,
                {
                    "grant_id": owner_grant.pk,
                    "review_id": str(review.pk),
                    "text": "Thanks for ordering!",
                },
                headers,
            )
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda _: attempt(), range(2)))

    statuses = sorted(resp.status_code for resp in responses)
    assert statuses in ([200, 201], [201, 409]), [(r.status_code, r.content) for r in responses]
    for resp in responses:
        if resp.status_code == 409:
            assert resp.json() == {"error": "retry"}
    assert ReviewReply.objects.filter(review=review).count() == 1


@pytest.mark.django_db
def test_unpublishing_review_hides_reply_and_blocks_new_replies():
    from apps.replies.models import ReviewReply

    cafe = _make_restaurant("quote-cafe", "Quote Cafe", "مقهى")
    customer = _make_user("cust@example.test")
    owner = _make_user("review-owner@example.test")
    owner_grant = owner.grants.create(role="restaurant", restaurant=cafe, member_role="owner")
    published = _make_review(cafe, customer, rating=4, text="Warm meal")
    hidden = _make_review(cafe, customer, rating=2, text="UNPUBLISHED_TEXT", status="hidden")

    client, headers = _native_client(owner, owner_grant)

    # Hidden review is omitted from owner list and cannot receive a reply.
    initial_list = client.get(WORKSPACE_REVIEWS, {"grant_id": owner_grant.pk}, **headers)
    assert [item["id"] for item in initial_list.json()["reviews"]] == [str(published.pk)]
    assert "UNPUBLISHED_TEXT" not in initial_list.content.decode("utf-8")
    hidden_post = _post_json(
        client,
        WORKSPACE_REPLIES,
        {"grant_id": owner_grant.pk, "review_id": str(hidden.pk), "text": "Cannot reply"},
        headers,
    )
    assert hidden_post.status_code == 404
    assert hidden_post.json() == {"error": "review_not_found"}

    # Reply while published.
    created = _post_json(
        client,
        WORKSPACE_REPLIES,
        {"grant_id": owner_grant.pk, "review_id": str(published.pk), "text": "We appreciate you!"},
        headers,
    )
    assert created.status_code == 201
    visible_qs = Review.objects.filter(
        restaurant=cafe, status=Review.Status.PUBLISHED
    ).select_related("reply")
    assert [row.reply.text for row in visible_qs] == ["We appreciate you!"]

    # Removing the review from publication hides the review and its reply.
    Review.objects.filter(pk=published.pk).update(status="hidden")
    after_hide = client.get(WORKSPACE_REVIEWS, {"grant_id": owner_grant.pk}, **headers)
    assert after_hide.status_code == 200
    assert after_hide.json()["reviews"] == []
    assert "We appreciate you!" not in after_hide.content.decode("utf-8")
    assert not Review.objects.filter(
        restaurant=cafe, status=Review.Status.PUBLISHED
    ).select_related("reply").exists()
    blocked_after_hide = _post_json(
        client,
        WORKSPACE_REPLIES,
        {"grant_id": owner_grant.pk, "review_id": str(published.pk), "text": "We appreciate you!"},
        headers,
    )
    assert blocked_after_hide.status_code == 404
    assert blocked_after_hide.json() == {"error": "review_not_found"}

    # Re-publishing restores the original reply without duplicating it.
    Review.objects.filter(pk=published.pk).update(status=Review.Status.PUBLISHED)
    after_republish = client.get(WORKSPACE_REVIEWS, {"grant_id": owner_grant.pk}, **headers)
    assert after_republish.status_code == 200
    assert [item["reply"]["text"] for item in after_republish.json()["reviews"]] == [
        "We appreciate you!"
    ]
    assert ReviewReply.objects.filter(review=published).count() == 1
