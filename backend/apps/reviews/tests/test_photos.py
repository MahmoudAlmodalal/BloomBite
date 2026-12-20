from io import BytesIO
from uuid import uuid4

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client
from django.urls import include, path
from django.utils import timezone
from PIL import Image, PngImagePlugin

from apps.accounts.models import LoginSession, OperatorEvent, User
from apps.catalog.models import Restaurant
from apps.orders.models import Order
from apps.reviews.models import Review, ReviewPhoto

REVIEWS = "/api/v1/account/reviews"
CUSTOMER_PHOTO = "/api/v1/account/reviews/photo"
PUBLIC_PHOTO = "/api/v1/account/review-photo"
STAFF_PHOTOS = "/api/v1/staff/review-photos"
STAFF_PHOTO = "/api/v1/staff/review-photo"
STAFF_MODERATE = "/api/v1/staff/review-photos/moderate"

urlpatterns = [
    path("api/v1/", include("apps.accounts.urls")),
    path("api/v1/", include("apps.reviews.urls")),
    path("api/v1/", include("apps.reviews.photos")),
]

pytestmark = pytest.mark.urls(__name__)


@pytest.fixture(autouse=True)
def _fast_hashers(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]


def _make_restaurant(slug="photo-kitchen", *, is_visible=True, suspended=False):
    return Restaurant.objects.create(
        slug=slug,
        name_en="Photo Kitchen",
        name_ar="مطبخ الصور",
        description_en="Test restaurant",
        description_ar="وصف تجريبي",
        is_visible=is_visible,
        suspended=suspended,
    )


def _make_user(email, password="secret password"):
    return User.objects.create_user(
        email=email, password=password, is_verified=True, phone="+970599000123", name="Private Name"
    )


def _native_client(user, grant=None, *, mfa_verified=False, password="secret password"):
    client = Client()
    resp = client.post(
        "/api/v1/auth/native-login",
        {"email": user.email, "password": password},
        content_type="application/json",
    )
    assert resp.status_code == 200, resp.content
    token = resp.json()["token"]
    headers = {"HTTP_AUTHORIZATION": f"Bearer {token}"}
    if grant is not None and resp.json()["grant_id"] != grant.pk:
        if grant.role == "platform" and not mfa_verified:
            LoginSession.objects.filter(user=user, revoked_at=None).update(
                grant=grant, mfa_verified=False
            )
            return client, headers
        if grant.role == "platform" and mfa_verified:
            LoginSession.objects.filter(user=user, revoked_at=None).update(mfa_verified=True)
        sel = client.post(
            "/api/v1/workspace/select",
            {"grant_id": grant.pk},
            content_type="application/json",
            **headers,
        )
        assert sel.status_code == 200, sel.content
    elif grant is not None and grant.role == "platform" and mfa_verified:
        LoginSession.objects.filter(user=user, revoked_at=None).update(mfa_verified=True)
    return client, headers


def _make_order(customer, restaurant, *, order_status="delivered", delivery_status="delivered"):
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
        payment_status="paid",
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


def _make_review(customer, restaurant, *, status=Review.Status.PUBLISHED, order=None):
    if order is None:
        order = _make_order(customer, restaurant)
    return Review.objects.create(
        order=order,
        customer=customer,
        restaurant=restaurant,
        rating=5,
        text="Delicious!",
        status=status,
        published_at=timezone.now() if status == Review.Status.PUBLISHED else None,
    )


def _image_upload(
    *,
    fmt="PNG",
    size=(24, 18),
    color="orange",
    content_type="image/png",
    name="dish.png",
    secret_comment=None,
):
    buf = BytesIO()
    img = Image.new("RGB", size, color)
    if fmt == "PNG" and secret_comment:
        meta = PngImagePlugin.PngInfo()
        meta.add_text("Comment", secret_comment)
        img.save(buf, format="PNG", pnginfo=meta)
    else:
        img.save(buf, format=fmt)
    return SimpleUploadedFile(name, buf.getvalue(), content_type=content_type)


def _animated_webp_upload():
    buf = BytesIO()
    first = Image.new("RGB", (8, 8), "red")
    second = Image.new("RGB", (8, 8), "blue")
    first.save(buf, format="WEBP", save_all=True, append_images=[second], duration=100, loop=0)
    return SimpleUploadedFile("anim.webp", buf.getvalue(), content_type="image/webp")


@pytest.mark.django_db
def test_author_can_attach_normalized_pending_photo_and_review_works_without_photo():
    restaurant = _make_restaurant("attach-spot")
    customer = _make_user("author@example.test")
    customer.grants.create(role="customer")
    order = _make_order(customer, restaurant)
    client, headers = _native_client(customer)

    # Review submission works without any photo.
    review_resp = client.post(
        REVIEWS,
        {"order_id": str(order.id), "rating": 5, "text": "Great food"},
        content_type="application/json",
        **headers,
    )
    assert review_resp.status_code == 201, review_resp.content
    review_id = review_resp.json()["review"]["id"]

    # Absent photo reports null cleanly and cannot be fetched publicly.
    absent = client.get(f"{CUSTOMER_PHOTO}?review={review_id}", **headers)
    assert absent.status_code == 200, absent.content
    assert "no-store" in absent["Cache-Control"]
    assert absent.json() == {"review_id": review_id, "photo": None}
    assert Client().get(f"{PUBLIC_PHOTO}?review={review_id}").status_code == 404

    upload = _image_upload(
        fmt="PNG",
        size=(1200, 900),
        color="green",
        content_type="image/png",
        name="meal.png",
        secret_comment="EXIF_OR_META_SECRET_TOKEN",
    )
    resp = client.post(CUSTOMER_PHOTO, {"review_id": review_id, "photo": upload}, **headers)
    assert resp.status_code == 201, resp.content
    assert "no-store" in resp["Cache-Control"]
    photo = resp.json()["photo"]
    assert photo["review_id"] == review_id
    assert photo["status"] == "pending"
    assert photo["publicly_visible"] is False
    assert photo["public_url"] is None
    assert photo["moderation_reason"] == ""
    assert photo["revision"] == 1

    saved = ReviewPhoto.objects.get(review_id=review_id)
    raw = bytes(saved.jpeg)
    assert raw.startswith(b"\xff\xd8")
    assert b"EXIF_OR_META_SECRET_TOKEN" not in raw
    with Image.open(BytesIO(raw)) as decoded:
        assert decoded.format == "JPEG"
        assert max(decoded.size) <= 768

    # Pending photo cannot be fetched publicly, even by direct URL.
    assert Client().get(f"{PUBLIC_PHOTO}?review={review_id}").status_code == 404
    assert Review.objects.filter(order=order).count() == 1


@pytest.mark.django_db
def test_only_eligible_author_can_upload_or_read_private_photo_status():
    restaurant = _make_restaurant("auth-spot")
    alice = _make_user("alice-photo@example.test")
    alice.grants.create(role="customer")
    bob = _make_user("bob-photo@example.test")
    bob.grants.create(role="customer")
    staff = _make_user("owner-photo@example.test")
    staff_grant = staff.grants.create(role="restaurant", restaurant=restaurant, member_role="owner")

    review = _make_review(alice, restaurant)
    undelivered_order = _make_order(
        alice, restaurant, order_status="preparing", delivery_status="assigned"
    )
    undelivered_review = _make_review(alice, restaurant, order=undelivered_order)

    anon = Client()
    assert anon.get(f"{CUSTOMER_PHOTO}?review={review.id}").status_code == 401
    assert (
        anon.post(CUSTOMER_PHOTO, {"review_id": str(review.id), "photo": _image_upload()}).status_code
        == 401
    )

    staff_client, staff_headers = _native_client(staff, grant=staff_grant)
    assert (
        staff_client.get(f"{CUSTOMER_PHOTO}?review={review.id}", **staff_headers).status_code == 403
    )
    assert (
        staff_client.post(
            CUSTOMER_PHOTO,
            {"review_id": str(review.id), "photo": _image_upload()},
            **staff_headers,
        ).status_code
        == 403
    )

    bob_client, bob_headers = _native_client(bob)
    assert bob_client.get(f"{CUSTOMER_PHOTO}?review={review.id}", **bob_headers).status_code == 404
    foreign_upload = bob_client.post(
        CUSTOMER_PHOTO,
        {"review_id": str(review.id), "photo": _image_upload()},
        **bob_headers,
    )
    assert foreign_upload.status_code == 404
    assert foreign_upload.json() == {"error": "review_not_found"}

    # Non-author cannot probe media validation errors on another user's review.
    bad_foreign = bob_client.post(
        CUSTOMER_PHOTO,
        {
            "review_id": str(review.id),
            "photo": SimpleUploadedFile("bad.txt", b"hello", content_type="text/plain"),
        },
        **bob_headers,
    )
    assert bad_foreign.status_code == 404

    missing = bob_client.post(
        CUSTOMER_PHOTO,
        {"review_id": str(uuid4()), "photo": _image_upload()},
        **bob_headers,
    )
    assert missing.status_code == 404

    alice_client, alice_headers = _native_client(alice)
    ineligible = alice_client.post(
        CUSTOMER_PHOTO,
        {"review_id": str(undelivered_review.id), "photo": _image_upload()},
        **alice_headers,
    )
    assert ineligible.status_code == 409
    assert ineligible.json()["error"] == "order_not_delivered"
    assert ineligible.json()["message"]

    # Expired session rejected cleanly.
    LoginSession.objects.filter(user=alice).update(expires_at=timezone.now())
    expired = alice_client.post(
        CUSTOMER_PHOTO,
        {"review_id": str(review.id), "photo": _image_upload()},
        **alice_headers,
    )
    assert expired.status_code == 401
    assert ReviewPhoto.objects.count() == 0


@pytest.mark.django_db
def test_rejects_invalid_media_type_size_and_content_with_useful_errors():
    restaurant = _make_restaurant("validate-spot")
    customer = _make_user("validate@example.test")
    customer.grants.create(role="customer")
    review = _make_review(customer, restaurant)
    client, headers = _native_client(customer)

    # Missing file
    missing = client.post(CUSTOMER_PHOTO, {"review_id": str(review.id)}, **headers)
    assert missing.status_code == 400
    assert missing.json()["error"] == "missing_photo"
    assert missing.json()["message"]

    # Bad review_id / extra fields
    bad_id = client.post(
        CUSTOMER_PHOTO, {"review_id": "not-a-uuid", "photo": _image_upload()}, **headers
    )
    assert bad_id.status_code == 400
    assert bad_id.json()["error"] == "invalid_review_id"
    assert bad_id.json()["message"]

    extra = client.post(
        CUSTOMER_PHOTO,
        {"review_id": str(review.id), "status": "approved", "photo": _image_upload()},
        **headers,
    )
    assert extra.status_code == 400
    assert extra.json()["error"] == "invalid_payload"

    png_bytes = _image_upload(fmt="PNG", content_type="image/png").read()
    oversized = SimpleUploadedFile(
        "big.png", png_bytes + bytes(5 * 1024 * 1024), content_type="image/png"
    )
    too_large = client.post(
        CUSTOMER_PHOTO, {"review_id": str(review.id), "photo": oversized}, **headers
    )
    assert too_large.status_code == 413
    assert too_large.json()["error"] == "photo_too_large"
    assert "5 MB" in too_large.json()["message"]

    large_dim_buf = BytesIO()
    Image.new("RGB", (3500, 3500), "white").save(large_dim_buf, format="PNG")
    cases = [
        (SimpleUploadedFile("empty.png", b"", content_type="image/png"), "invalid_photo"),
        (
            SimpleUploadedFile("note.txt", b"not an image", content_type="text/plain"),
            "unsupported_media_type",
        ),
        (
            SimpleUploadedFile("anim.gif", b"GIF89a", content_type="image/gif"),
            "unsupported_media_type",
        ),
        (
            SimpleUploadedFile("spoof.jpg", png_bytes, content_type="image/jpeg"),
            "invalid_photo",
        ),
        (
            SimpleUploadedFile("corrupt.jpg", b"not a jpeg", content_type="image/jpeg"),
            "invalid_photo",
        ),
        (_animated_webp_upload(), "invalid_photo"),
        (
            SimpleUploadedFile("huge.png", large_dim_buf.getvalue(), content_type="image/png"),
            "invalid_photo",
        ),
    ]
    for bad_upload, expected_code in cases:
        resp = client.post(
            CUSTOMER_PHOTO, {"review_id": str(review.id), "photo": bad_upload}, **headers
        )
        assert resp.status_code == 400, (bad_upload.name, resp.status_code, resp.content)
        assert resp.json()["error"] == expected_code, (bad_upload.name, resp.json())
        assert resp.json()["message"], bad_upload.name

    assert not ReviewPhoto.objects.filter(review=review).exists()


@pytest.mark.django_db
def test_retrying_or_replacing_photo_cannot_create_second_review_or_bypass_rejection():
    restaurant = _make_restaurant("retry-spot")
    customer = _make_user("retry@example.test")
    customer.grants.create(role="customer")
    moderator = _make_user("mod-retry@example.test")
    review = _make_review(customer, restaurant)
    client, headers = _native_client(customer)

    first_bytes = _image_upload(fmt="JPEG", color="red", content_type="image/jpeg").read()
    first = client.post(
        CUSTOMER_PHOTO,
        {
            "review_id": str(review.id),
            "photo": SimpleUploadedFile("one.jpg", first_bytes, content_type="image/jpeg"),
        },
        **headers,
    )
    assert first.status_code == 201, first.content
    first_photo = first.json()["photo"]

    # Exact retry is idempotent (200, same id, same revision, 1 review, 1 photo).
    retry = client.post(
        CUSTOMER_PHOTO,
        {
            "review_id": str(review.id),
            "photo": SimpleUploadedFile("one.jpg", first_bytes, content_type="image/jpeg"),
        },
        **headers,
    )
    assert retry.status_code == 200, retry.content
    assert retry.json()["photo"] == first_photo
    assert Review.objects.count() == 1
    assert ReviewPhoto.objects.count() == 1

    # Invalid replacement leaves existing photo intact.
    bad = client.post(
        CUSTOMER_PHOTO,
        {
            "review_id": str(review.id),
            "photo": SimpleUploadedFile("bad.jpg", b"broken", content_type="image/jpeg"),
        },
        **headers,
    )
    assert bad.status_code == 400
    assert ReviewPhoto.objects.get(review=review).revision == 1

    # Re-uploading identical rejected image does NOT reset status to pending.
    ReviewPhoto.objects.filter(review=review).update(
        status=ReviewPhoto.Status.REJECTED,
        moderated_by=moderator,
        moderated_at=timezone.now(),
        moderation_reason="Blurry photo",
        revision=2,
    )
    rejected_retry = client.post(
        CUSTOMER_PHOTO,
        {
            "review_id": str(review.id),
            "photo": SimpleUploadedFile("one.jpg", first_bytes, content_type="image/jpeg"),
        },
        **headers,
    )
    assert rejected_retry.status_code == 200, rejected_retry.content
    assert rejected_retry.json()["photo"]["status"] == "rejected"
    assert rejected_retry.json()["photo"]["moderation_reason"] == "Blurry photo"
    assert rejected_retry.json()["photo"]["revision"] == 2

    # Uploading a new valid photo replaces bytes and resets moderation to pending.
    second_bytes = _image_upload(
        fmt="WEBP", size=(40, 40), color="blue", content_type="image/webp", name="two.webp"
    ).read()
    replaced = client.post(
        CUSTOMER_PHOTO,
        {
            "review_id": str(review.id),
            "photo": SimpleUploadedFile("two.webp", second_bytes, content_type="image/webp"),
        },
        **headers,
    )
    assert replaced.status_code == 200, replaced.content
    replaced_photo = replaced.json()["photo"]
    assert replaced_photo["id"] == first_photo["id"]
    assert replaced_photo["status"] == "pending"
    assert replaced_photo["publicly_visible"] is False
    assert replaced_photo["public_url"] is None
    assert replaced_photo["moderation_reason"] == ""
    assert replaced_photo["revision"] == 3
    assert Review.objects.count() == 1
    assert ReviewPhoto.objects.count() == 1

    # Identical retry after approval preserves approved status instead of unapproving.
    ReviewPhoto.objects.filter(review=review).update(
        status=ReviewPhoto.Status.APPROVED,
        moderated_by=moderator,
        moderated_at=timezone.now(),
        revision=4,
    )
    approved_retry = client.post(
        CUSTOMER_PHOTO,
        {
            "review_id": str(review.id),
            "photo": SimpleUploadedFile("two.webp", second_bytes, content_type="image/webp"),
        },
        **headers,
    )
    assert approved_retry.status_code == 200
    assert approved_retry.json()["photo"]["status"] == "approved"
    assert approved_retry.json()["photo"]["revision"] == 4


@pytest.mark.django_db
def test_public_review_photo_serves_only_approved_media_on_published_visible_reviews():
    visible = _make_restaurant("public-visible-spot")
    hidden_rest = _make_restaurant("public-hidden-spot", is_visible=False)
    suspended_rest = _make_restaurant("public-suspended-spot", suspended=True)
    customer = _make_user("public-author@example.test")
    customer.grants.create(role="customer")
    moderator = _make_user("public-mod@example.test")

    def make_with_photo(restaurant, *, review_status=Review.Status.PUBLISHED, photo_status=None):
        review = _make_review(customer, restaurant, status=review_status)
        if photo_status is not None:
            raw = _image_upload(fmt="JPEG", color="purple", content_type="image/jpeg").read()
            ReviewPhoto.objects.create(
                review=review,
                jpeg=raw,
                status=photo_status,
                moderated_by=moderator if photo_status != ReviewPhoto.Status.PENDING else None,
                moderated_at=(
                    timezone.now() if photo_status != ReviewPhoto.Status.PENDING else None
                ),
            )
        return review

    approved = make_with_photo(visible, photo_status=ReviewPhoto.Status.APPROVED)
    pending = make_with_photo(visible, photo_status=ReviewPhoto.Status.PENDING)
    rejected = make_with_photo(visible, photo_status=ReviewPhoto.Status.REJECTED)
    absent = make_with_photo(visible, photo_status=None)
    unpublished = make_with_photo(
        visible, review_status="hidden", photo_status=ReviewPhoto.Status.APPROVED
    )
    hidden_rest_review = make_with_photo(hidden_rest, photo_status=ReviewPhoto.Status.APPROVED)
    suspended_rest_review = make_with_photo(
        suspended_rest, photo_status=ReviewPhoto.Status.APPROVED
    )

    anon = Client()
    for bad_url in (
        PUBLIC_PHOTO,
        f"{PUBLIC_PHOTO}?review=not-a-uuid",
        f"{PUBLIC_PHOTO}?review={approved.id}&review={pending.id}",
        f"{PUBLIC_PHOTO}?review={approved.id}&extra=1",
    ):
        bad = anon.get(bad_url)
        assert bad.status_code == 400, (bad_url, bad.content)

    # Approved photo on published review of visible restaurant is served publicly.
    ok = anon.get(f"{PUBLIC_PHOTO}?review={approved.id}")
    assert ok.status_code == 200, ok.content
    assert ok["Content-Type"] == "image/jpeg"
    assert ok["X-Content-Type-Options"] == "nosniff"
    assert "no-store" in ok["Cache-Control"]
    assert ok.content.startswith(b"\xff\xd8")

    # Author status confirms public availability only when visible.
    client, headers = _native_client(customer)
    visible_status = client.get(f"{CUSTOMER_PHOTO}?review={approved.id}", **headers).json()["photo"]
    assert visible_status["publicly_visible"] is True
    assert visible_status["public_url"] == f"{PUBLIC_PHOTO}?review={approved.id}"

    for blocked in (pending, rejected, absent, unpublished, hidden_rest_review, suspended_rest_review):
        resp = anon.get(f"{PUBLIC_PHOTO}?review={blocked.id}")
        assert resp.status_code == 404, (blocked.id, blocked.status, resp.status_code)

    hidden_status = client.get(
        f"{CUSTOMER_PHOTO}?review={unpublished.id}", **headers
    ).json()["photo"]
    assert hidden_status["status"] == "approved"
    assert hidden_status["publicly_visible"] is False
    assert hidden_status["public_url"] is None


@pytest.mark.django_db
def test_support_scoped_moderation_approves_rejects_with_audit_and_blocks_other_roles():
    restaurant = _make_restaurant("mod-spot")
    customer = _make_user("mod-customer@example.test")
    customer.grants.create(role="customer")
    review = _make_review(customer, restaurant)
    cust_client, cust_headers = _native_client(customer)

    uploaded = cust_client.post(
        CUSTOMER_PHOTO,
        {"review_id": str(review.id), "photo": _image_upload(fmt="PNG", color="teal")},
        **cust_headers,
    )
    assert uploaded.status_code == 201
    review_id = str(review.id)

    # Platform support without MFA is rejected.
    moderator = _make_user("review-moderator@example.test")
    support_grant = moderator.grants.create(role="platform", support=True)
    unverified_client, unverified_headers = _native_client(
        moderator, grant=support_grant, mfa_verified=False
    )
    assert (
        unverified_client.get(
            f"{STAFF_PHOTOS}?grant_id={support_grant.pk}", **unverified_headers
        ).status_code
        == 403
    )
    assert (
        unverified_client.post(
            STAFF_MODERATE,
            {
                "grant_id": support_grant.pk,
                "review_id": review_id,
                "action": "approve",
                "revision": 1,
            },
            content_type="application/json",
            **unverified_headers,
        ).status_code
        == 403
    )

    # Non-support platform roles, restaurant owners, customers, and anonymous are denied.
    for email, grant_kwargs in (
        ("ops-only@example.test", {"role": "platform", "operations": True}),
        ("finance-only@example.test", {"role": "platform", "finance": True}),
        ("admin-only@example.test", {"role": "platform", "can_manage": True}),
        (
            "rest-owner@example.test",
            {"role": "restaurant", "restaurant": restaurant, "member_role": "owner"},
        ),
    ):
        user = _make_user(email)
        grant = user.grants.create(**grant_kwargs)
        c, h = _native_client(user, grant=grant, mfa_verified=grant_kwargs["role"] == "platform")
        assert c.get(f"{STAFF_PHOTOS}?grant_id={grant.pk}", **h).status_code == 403
        assert (
            c.get(f"{STAFF_PHOTO}?review={review_id}&grant_id={grant.pk}", **h).status_code == 403
        )
        assert (
            c.post(
                STAFF_MODERATE,
                {
                    "grant_id": grant.pk,
                    "review_id": review_id,
                    "action": "approve",
                    "revision": 1,
                },
                content_type="application/json",
                **h,
            ).status_code
            == 403
        )
    assert Client().get(f"{STAFF_PHOTOS}?grant_id={support_grant.pk}").status_code == 401
    assert cust_client.get(f"{STAFF_PHOTOS}?grant_id={support_grant.pk}", **cust_headers).status_code == 403

    # MFA-verified support moderator can list pending photos without customer PII and preview image.
    mod_client, mod_headers = _native_client(moderator, grant=support_grant, mfa_verified=True)
    # Wrong grant_id is denied.
    assert mod_client.get(f"{STAFF_PHOTOS}?grant_id={support_grant.pk + 1}", **mod_headers).status_code == 403

    queue = mod_client.get(f"{STAFF_PHOTOS}?grant_id={support_grant.pk}", **mod_headers)
    assert queue.status_code == 200, queue.content
    assert "no-store" in queue["Cache-Control"]
    items = queue.json()["photos"]
    assert len(items) == 1
    item = items[0]
    assert item["review_id"] == review_id
    assert item["status"] == "pending"
    assert item["revision"] == 1
    assert item["publicly_visible"] is False
    assert item["preview_url"] == f"{STAFF_PHOTO}?review={review_id}&grant_id={support_grant.pk}"
    assert "email" not in item and "phone" not in item and "customer_id" not in item
    assert customer.email not in queue.content.decode()
    assert customer.phone not in queue.content.decode()
    assert customer.name not in queue.content.decode()

    preview = mod_client.get(item["preview_url"], **mod_headers)
    assert preview.status_code == 200
    assert preview["Content-Type"] == "image/jpeg"
    assert preview["X-Content-Type-Options"] == "nosniff"
    assert "no-store" in preview["Cache-Control"]
    assert preview.content.startswith(b"\xff\xd8")

    # Public URL still 404 before approval.
    assert Client().get(f"{PUBLIC_PHOTO}?review={review_id}").status_code == 404

    # Rejection requires a non-empty reason.
    missing_reason = mod_client.post(
        STAFF_MODERATE,
        {
            "grant_id": support_grant.pk,
            "review_id": review_id,
            "action": "reject",
            "revision": 1,
            "reason": "   ",
        },
        content_type="application/json",
        **mod_headers,
    )
    assert missing_reason.status_code == 400
    assert missing_reason.json()["error"] == "reason_required"

    # Approve writes audit event and makes photo publicly fetchable.
    approve = mod_client.post(
        STAFF_MODERATE,
        {
            "grant_id": support_grant.pk,
            "review_id": review_id,
            "action": "approve",
            "revision": 1,
            "reason": "Looks clear",
        },
        content_type="application/json",
        **mod_headers,
    )
    assert approve.status_code == 200, approve.content
    approved_item = approve.json()["photo"]
    assert approved_item["status"] == "approved"
    assert approved_item["publicly_visible"] is True
    assert approved_item["public_url"] == f"{PUBLIC_PHOTO}?review={review_id}"
    assert approved_item["revision"] == 2
    assert Client().get(f"{PUBLIC_PHOTO}?review={review_id}").status_code == 200

    # Stale revision and no-op transition rejected cleanly.
    stale = mod_client.post(
        STAFF_MODERATE,
        {
            "grant_id": support_grant.pk,
            "review_id": review_id,
            "action": "reject",
            "revision": 1,
            "reason": "Stale",
        },
        content_type="application/json",
        **mod_headers,
    )
    assert stale.status_code == 409
    assert stale.json()["error"] == "stale_revision"

    noop = mod_client.post(
        STAFF_MODERATE,
        {
            "grant_id": support_grant.pk,
            "review_id": review_id,
            "action": "approve",
            "revision": 2,
        },
        content_type="application/json",
        **mod_headers,
    )
    assert noop.status_code == 400
    assert noop.json()["error"] == "invalid_transition"

    # Takedown (approved -> rejected) hides public URL immediately and audits redacted reason.
    reject = mod_client.post(
        STAFF_MODERATE,
        {
            "grant_id": support_grant.pk,
            "review_id": review_id,
            "action": "reject",
            "revision": 2,
            "reason": "Contact leak owner@example.test",
        },
        content_type="application/json",
        **mod_headers,
    )
    assert reject.status_code == 200, reject.content
    rejected_item = reject.json()["photo"]
    assert rejected_item["status"] == "rejected"
    assert rejected_item["publicly_visible"] is False
    assert rejected_item["public_url"] is None
    assert rejected_item["revision"] == 3
    assert Client().get(f"{PUBLIC_PHOTO}?review={review_id}").status_code == 404

    # Customer sees rejected status and no public URL.
    customer_status = cust_client.get(f"{CUSTOMER_PHOTO}?review={review_id}", **cust_headers).json()["photo"]
    assert customer_status["status"] == "rejected"
    assert customer_status["publicly_visible"] is False
    assert customer_status["public_url"] is None
    assert customer_status["moderation_reason"] == "Contact leak owner@example.test"

    events = list(OperatorEvent.objects.order_by("id"))
    assert len(events) == 2
    assert events[0].action == "review_photo_approve"
    assert events[0].operator_id == moderator.pk
    assert events[0].restaurant_id == restaurant.pk
    assert events[0].target_user_id == customer.pk
    assert events[0].before == {"state": "pending", "revision": 1, "order_id": str(review.order_id)}
    assert events[0].after == {"state": "approved", "revision": 2, "order_id": str(review.order_id)}
    assert events[0].reason == "Looks clear"
    assert events[0].status == 200

    assert events[1].action == "review_photo_reject"
    assert events[1].before == {"state": "approved", "revision": 2, "order_id": str(review.order_id)}
    assert events[1].after == {"state": "rejected", "revision": 3, "order_id": str(review.order_id)}
    assert "owner@example.test" not in events[1].reason
    assert "[redacted]" in events[1].reason


@pytest.mark.django_db
def test_review_photo_db_constraints():
    from django.db import IntegrityError, transaction

    restaurant = _make_restaurant("constraint-spot")
    customer = _make_user("constraint@example.test")
    review = _make_review(customer, restaurant)
    raw = _image_upload(fmt="JPEG", color="black", content_type="image/jpeg").read()

    with pytest.raises(IntegrityError), transaction.atomic():
        ReviewPhoto.objects.create(review=review, jpeg=raw, status="unknown")

    ReviewPhoto.objects.create(review=review, jpeg=raw, status=ReviewPhoto.Status.PENDING)
    with pytest.raises(IntegrityError), transaction.atomic():
        ReviewPhoto.objects.create(review=review, jpeg=raw, status=ReviewPhoto.Status.PENDING)
