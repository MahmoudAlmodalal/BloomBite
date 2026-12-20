"""Customer review photo upload, approved public serving, and support moderation."""

import re
from uuid import UUID

from django.db import transaction
from django.http import HttpResponse, JsonResponse
from django.urls import path
from django.utils import timezone

from apps.accounts.audit import record
from apps.accounts.core import endpoint, error, require_scope
from apps.accounts.images import normalized_jpeg
from apps.cart.services import require_active_customer
from apps.catalog.selectors.restaurants import visible_restaurants

from .models import Review, ReviewPhoto

_UUID_PATTERN = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)
_MAX_PHOTO_BYTES = 5 * 1024 * 1024
_MAX_REASON_LENGTH = 500
_ALLOWED_MIME_TYPES = frozenset({"image/jpeg", "image/png", "image/webp"})
_STAFF_STATUS_FILTERS = frozenset(
    {
        ReviewPhoto.Status.PENDING,
        ReviewPhoto.Status.APPROVED,
        ReviewPhoto.Status.REJECTED,
        "all",
    }
)
_MODERATION_FIELDS = frozenset({"grant_id", "review_id", "action", "revision", "reason"})


def _iso(value):
    return value.isoformat() if value is not None else None


def _parse_uuid(raw):
    if not isinstance(raw, str) or not _UUID_PATTERN.match(raw):
        return None
    try:
        return UUID(raw)
    except ValueError:
        return None


def _detail_error(code, message, status=400):
    return JsonResponse({"error": code, "message": message}, status=status)


def _public_url(review_id):
    return f"/api/v1/account/review-photo?review={review_id}"


def _is_publicly_visible(photo, review, restaurant_visible):
    return (
        photo.status == ReviewPhoto.Status.APPROVED
        and review.status == Review.Status.PUBLISHED
        and restaurant_visible
    )


def _serialize_customer_photo(photo, review, restaurant_visible):
    visible = _is_publicly_visible(photo, review, restaurant_visible)
    return {
        "id": str(photo.id),
        "review_id": str(photo.review_id),
        "status": photo.status,
        "publicly_visible": visible,
        "public_url": _public_url(photo.review_id) if visible else None,
        "moderation_reason": (
            photo.moderation_reason if photo.status == ReviewPhoto.Status.REJECTED else ""
        ),
        "revision": photo.revision,
        "moderated_at": _iso(photo.moderated_at),
        "created_at": _iso(photo.created_at),
        "updated_at": _iso(photo.updated_at),
    }


def _get_customer_photo(request):
    values = request.GET.getlist("review")
    if len(values) != 1:
        return _detail_error("invalid_review_id", "Provide a valid review ID.", 400)
    if set(request.GET.keys()) != {"review"}:
        return _detail_error("invalid_payload", "Unexpected query parameters.", 400)
    review_id = _parse_uuid(values[0])
    if review_id is None:
        return _detail_error("invalid_review_id", "Provide a valid review ID.", 400)

    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)
        review = Review.objects.filter(pk=review_id, customer=request.identity).first()
        if review is None:
            return error("review_not_found", 404)
        photo = ReviewPhoto.objects.filter(review=review).first()
        restaurant_visible = (
            visible_restaurants().filter(pk=review.restaurant_id).exists()
            if photo is not None
            else False
        )
    return JsonResponse(
        {
            "review_id": str(review.id),
            "photo": (
                _serialize_customer_photo(photo, review, restaurant_visible)
                if photo is not None
                else None
            ),
        }
    )


def _upload_customer_photo(request):
    if request.GET:
        return _detail_error("invalid_payload", "Unexpected query parameters.", 400)
    review_ids = request.data.getlist("review_id") if hasattr(request.data, "getlist") else []
    if set(request.data.keys()) != {"review_id"} or len(review_ids) != 1:
        return _detail_error(
            "invalid_payload", "Provide one review_id and one photo file.", 400
        )
    review_id = _parse_uuid(review_ids[0])
    if review_id is None:
        return _detail_error("invalid_review_id", "Provide a valid review ID.", 400)

    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)
        review = (
            Review.objects.select_related("order")
            .filter(pk=review_id, customer=request.identity)
            .first()
        )
        if review is None:
            return error("review_not_found", 404)
        if review.order.order_status != "delivered" or review.order.delivery_status != "delivered":
            return _detail_error(
                "order_not_delivered", "Only delivered orders can include review photos.", 409
            )

    if not request.FILES or "photo" not in request.FILES:
        return _detail_error(
            "missing_photo", "Select a JPEG, PNG, or WebP photo to upload.", 400
        )
    if set(request.FILES.keys()) != {"photo"} or len(request.FILES.getlist("photo")) != 1:
        return _detail_error("invalid_payload", "Upload a single photo file.", 400)

    upload = request.FILES["photo"]
    if upload.size == 0:
        return _detail_error("invalid_photo", "The uploaded photo file is empty.", 400)
    if upload.size > _MAX_PHOTO_BYTES:
        return _detail_error("photo_too_large", "Photo must be 5 MB or smaller.", 413)
    if upload.content_type not in _ALLOWED_MIME_TYPES:
        return _detail_error(
            "unsupported_media_type", "Upload a JPEG, PNG, or WebP image.", 400
        )
    try:
        jpeg_bytes = normalized_jpeg(upload)
    except ValueError:
        return _detail_error(
            "invalid_photo",
            "Upload a valid non-animated JPEG, PNG, or WebP image up to 5 MB and 12 MP.",
            400,
        )

    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)
        review = (
            Review.objects.select_for_update()
            .select_related("order")
            .filter(pk=review_id, customer=request.identity)
            .first()
        )
        if review is None:
            return error("review_not_found", 404)
        if review.order.order_status != "delivered" or review.order.delivery_status != "delivered":
            return _detail_error(
                "order_not_delivered", "Only delivered orders can include review photos.", 409
            )
        existing = ReviewPhoto.objects.select_for_update().filter(review=review).first()
        if existing is None:
            photo = ReviewPhoto.objects.create(
                review=review,
                jpeg=jpeg_bytes,
                status=ReviewPhoto.Status.PENDING,
            )
            status_code = 201
        elif bytes(existing.jpeg) == jpeg_bytes:
            photo = existing
            status_code = 200
        else:
            existing.jpeg = jpeg_bytes
            existing.status = ReviewPhoto.Status.PENDING
            existing.moderated_by = None
            existing.moderated_at = None
            existing.moderation_reason = ""
            existing.revision += 1
            existing.save(
                update_fields=[
                    "jpeg",
                    "status",
                    "moderated_by",
                    "moderated_at",
                    "moderation_reason",
                    "revision",
                    "updated_at",
                ]
            )
            photo = existing
            status_code = 200
        restaurant_visible = visible_restaurants().filter(pk=review.restaurant_id).exists()

    return JsonResponse(
        {"photo": _serialize_customer_photo(photo, review, restaurant_visible)},
        status=status_code,
    )


@endpoint(("GET", "POST"), access="customer")
def customer_review_photo(request):
    if request.method == "GET":
        return _get_customer_photo(request)
    return _upload_customer_photo(request)


def _jpeg_response(photo):
    response = HttpResponse(bytes(photo.jpeg), content_type="image/jpeg")
    response["X-Content-Type-Options"] = "nosniff"
    return response


def _serialize_staff_photo(photo, review, restaurant_visible, grant_id):
    visible = _is_publicly_visible(photo, review, restaurant_visible)
    return {
        "id": str(photo.id),
        "review_id": str(photo.review_id),
        "restaurant_id": str(review.restaurant_id),
        "rating": review.rating,
        "review_status": review.status,
        "status": photo.status,
        "publicly_visible": visible,
        "public_url": _public_url(photo.review_id) if visible else None,
        "preview_url": f"/api/v1/staff/review-photo?review={photo.review_id}&grant_id={grant_id}",
        "moderation_reason": photo.moderation_reason,
        "revision": photo.revision,
        "moderated_by_id": photo.moderated_by_id,
        "moderated_at": _iso(photo.moderated_at),
        "created_at": _iso(photo.created_at),
        "updated_at": _iso(photo.updated_at),
    }


@endpoint(method="GET", access="public")
def public_review_photo(request):
    values = request.GET.getlist("review")
    if len(values) != 1 or set(request.GET.keys()) != {"review"}:
        return _detail_error("invalid_review_id", "Provide a valid review ID.", 400)
    review_id = _parse_uuid(values[0])
    if review_id is None:
        return _detail_error("invalid_review_id", "Provide a valid review ID.", 400)

    photo = (
        ReviewPhoto.objects.filter(
            review_id=review_id,
            status=ReviewPhoto.Status.APPROVED,
            review__status=Review.Status.PUBLISHED,
            review__restaurant__in=visible_restaurants(),
        )
        .only("jpeg")
        .first()
    )
    if photo is None:
        return error("not_found", 404)
    return _jpeg_response(photo)


@endpoint(method="GET", access="platform")
@transaction.atomic
def staff_review_photos(request):
    denied = require_scope(request, "support")
    if denied is not None:
        return denied
    if not set(request.GET.keys()).issubset({"grant_id", "status"}):
        return _detail_error("invalid_payload", "Unexpected query parameters.", 400)
    statuses = request.GET.getlist("status")
    if len(statuses) > 1:
        return _detail_error("invalid_status", "Provide a single status filter.", 400)
    selected_status = statuses[0] if statuses else ReviewPhoto.Status.PENDING
    if selected_status not in _STAFF_STATUS_FILTERS:
        return _detail_error("invalid_status", "Unknown moderation status filter.", 400)

    qs = ReviewPhoto.objects.select_related("review").order_by("created_at", "id")
    if selected_status != "all":
        qs = qs.filter(status=selected_status)
    photos = list(qs)
    visible_ids = set(
        visible_restaurants()
        .filter(pk__in=[photo.review.restaurant_id for photo in photos])
        .values_list("pk", flat=True)
    )
    grant_id = request.login_session.grant_id
    return JsonResponse(
        {
            "photos": [
                _serialize_staff_photo(
                    photo,
                    photo.review,
                    photo.review.restaurant_id in visible_ids,
                    grant_id,
                )
                for photo in photos
            ]
        }
    )


@endpoint(method="GET", access="platform")
@transaction.atomic
def staff_review_photo(request):
    denied = require_scope(request, "support")
    if denied is not None:
        return denied
    values = request.GET.getlist("review")
    if len(values) != 1 or set(request.GET.keys()) != {"grant_id", "review"}:
        return _detail_error("invalid_review_id", "Provide a valid review ID.", 400)
    review_id = _parse_uuid(values[0])
    if review_id is None:
        return _detail_error("invalid_review_id", "Provide a valid review ID.", 400)

    photo = ReviewPhoto.objects.filter(review_id=review_id).only("jpeg").first()
    if photo is None:
        return error("not_found", 404)
    return _jpeg_response(photo)


@endpoint(method="POST", access="platform")
@transaction.atomic
def moderate_review_photo(request):
    denied = require_scope(request, "support")
    if denied is not None:
        return denied
    if request.GET or request.content_type != "application/json":
        return _detail_error("invalid_payload", "Send a JSON moderation payload.", 400)
    data = request.data
    if not set(data.keys()).issubset(_MODERATION_FIELDS):
        return _detail_error("invalid_payload", "Unexpected moderation fields.", 400)

    review_id = _parse_uuid(data.get("review_id"))
    if review_id is None:
        return _detail_error("invalid_review_id", "Provide a valid review ID.", 400)

    action = data.get("action")
    if action not in ("approve", "reject"):
        return _detail_error("invalid_action", "Action must be approve or reject.", 400)

    revision = data.get("revision")
    if type(revision) is not int or revision < 1:
        return _detail_error("invalid_revision", "Provide a positive integer revision.", 400)

    raw_reason = data.get("reason", "")
    if raw_reason is None:
        reason = ""
    elif not isinstance(raw_reason, str):
        return _detail_error("invalid_reason", "Reason must be text.", 400)
    else:
        reason = raw_reason.strip()
    if len(reason) > _MAX_REASON_LENGTH or (reason and not reason.isprintable()):
        return _detail_error(
            "invalid_reason", "Reason must be printable text up to 500 characters.", 400
        )
    if action == "reject" and not reason:
        return _detail_error("reason_required", "Provide a reason when rejecting a photo.", 400)

    photo = (
        ReviewPhoto.objects.select_for_update()
        .select_related("review")
        .filter(review_id=review_id)
        .first()
    )
    if photo is None:
        return error("not_found", 404)

    review = photo.review
    restaurant_visible = visible_restaurants().filter(pk=review.restaurant_id).exists()
    grant_id = request.login_session.grant_id
    if photo.revision != revision:
        return JsonResponse(
            {
                "error": "stale_revision",
                "photo": _serialize_staff_photo(photo, review, restaurant_visible, grant_id),
            },
            status=409,
        )

    target_status = (
        ReviewPhoto.Status.APPROVED if action == "approve" else ReviewPhoto.Status.REJECTED
    )
    if photo.status == target_status:
        return _detail_error("invalid_transition", "Photo is already in that state.", 400)

    before = {
        "state": photo.status,
        "revision": photo.revision,
        "order_id": str(review.order_id),
    }
    photo.status = target_status
    photo.moderated_by = request.identity
    photo.moderated_at = timezone.now()
    photo.moderation_reason = reason
    photo.revision += 1
    photo.save(
        update_fields=[
            "status",
            "moderated_by",
            "moderated_at",
            "moderation_reason",
            "revision",
            "updated_at",
        ]
    )
    after = {
        "state": photo.status,
        "revision": photo.revision,
        "order_id": str(review.order_id),
    }
    record(
        request,
        f"review_photo_{action}",
        restaurant_id=review.restaurant_id,
        target_user_id=review.customer_id,
        before=before,
        after=after,
        reason=reason,
        status=200,
    )
    return JsonResponse(
        {"photo": _serialize_staff_photo(photo, review, restaurant_visible, grant_id)}
    )


urlpatterns = [
    path("account/reviews/photo", customer_review_photo),
    path("account/review-photo", public_review_photo),
    path("staff/review-photos", staff_review_photos),
    path("staff/review-photo", staff_review_photo),
    path("staff/review-photos/moderate", moderate_review_photo),
]
