"""Service layer for private review reports and audited moderation decisions."""

import hashlib
import re
from uuid import UUID

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.accounts import audit
from apps.accounts.models import LoginSession
from apps.catalog.selectors.restaurants import visible_restaurants
from apps.reviews.models import Review

from .models import REPORT_REASONS, ModerationDecision, ReviewReport

_UUID_PATTERN = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)
_ALLOWED_REPORT_FIELDS = frozenset({"review_id", "reason", "details"})
_MAX_TEXT_LENGTH = 500
_ALLOWED_WHITESPACE = frozenset({"\n", "\r", "\t"})
HIDDEN_STATUS = "hidden"
DECISION_ACTIONS = {
    "retain": ModerationDecision.Decision.RETAINED,
    "hide": ModerationDecision.Decision.HIDDEN,
}

REASON_LABELS = {
    "spam": ("Spam or promotional", "رسالة مزعجة أو ترويجية"),
    "harassment": ("Harassment or abuse", "إساءة أو مضايقة"),
    "off_topic": ("Off-topic", "خارج عن الموضوع"),
    "personal_info": ("Personal information", "معلومات شخصية"),
    "inappropriate": ("Inappropriate content", "محتوى غير لائق"),
    "other": ("Other", "أخرى"),
}

DECISION_LABELS = {
    "retained": ("Retained", "أُبقي عليه"),
    "hidden": ("Hidden", "مخفي"),
}

STATUS_LABELS = {
    "open": ("Open", "مفتوح"),
    "resolved": ("Resolved", "محسوم"),
    "published": ("Published", "منشور"),
    "hidden": ("Hidden", "مخفي"),
}


def parse_uuid(raw):
    if not isinstance(raw, str) or not _UUID_PATTERN.match(raw):
        return None
    try:
        return UUID(raw)
    except ValueError:
        return None


def clean_text(raw, *, required):
    if raw is None:
        return None if required else ""
    if not isinstance(raw, str):
        return None
    text = raw.strip()
    if len(text) > _MAX_TEXT_LENGTH:
        return None
    if required and not text:
        return None
    for char in text:
        if char not in _ALLOWED_WHITESPACE and not char.isprintable():
            return None
    return text


def resolve_optional_user(request):
    header = request.headers.get("Authorization")
    if header is not None:
        scheme, _, token = header.partition(" ")
        if scheme.lower() != "bearer" or not token:
            return None
        native = True
    else:
        token = request.COOKIES.get(settings.SESSION_COOKIE_NAME)
        if not token:
            return None
        native = False
    digest = hashlib.sha256(token.encode()).hexdigest()
    session = (
        LoginSession.objects.select_related("user")
        .filter(
            token_digest=digest,
            native=native,
            revoked_at=None,
            expires_at__gt=timezone.now(),
            user__is_active=True,
            user__is_verified=True,
            user__closed_at=None,
        )
        .first()
    )
    if session is None:
        return None
    expected = request.headers.get("X-Identity-ID")
    if expected is not None and expected != str(session.user_id):
        return None
    return session.user


def serialize_report_receipt(report):
    return {
        "id": str(report.id),
        "review_id": str(report.review_id),
        "reason": report.reason,
        "status": report.status,
        "created_at": report.created_at.isoformat(),
    }


def create_report(request):
    if request.content_type != "application/json":
        return None, ("invalid_payload", 400)
    data = request.data
    if not set(data).issubset(_ALLOWED_REPORT_FIELDS):
        return None, ("invalid_payload", 400)

    review_id = parse_uuid(data.get("review_id"))
    if review_id is None:
        return None, ("invalid_review_id", 400)

    reason = data.get("reason")
    if not isinstance(reason, str) or reason not in REPORT_REASONS:
        return None, ("invalid_reason", 400)

    details = clean_text(data.get("details"), required=False)
    if details is None:
        return None, ("invalid_details", 400)

    reporter = resolve_optional_user(request)
    with transaction.atomic():
        review = (
            Review.objects.select_for_update()
            .filter(
                pk=review_id,
                status=Review.Status.PUBLISHED,
                restaurant__in=visible_restaurants(),
            )
            .first()
        )
        if review is None:
            return None, ("review_not_found", 404)
        if (
            reporter is not None
            and ReviewReport.objects.filter(
                review=review,
                reporter=reporter,
                status=ReviewReport.Status.OPEN,
            ).exists()
        ):
            return None, ("already_reported", 409)
        try:
            with transaction.atomic():
                report = ReviewReport.objects.create(
                    review=review,
                    reporter=reporter,
                    reason=reason,
                    details=details,
                )
        except IntegrityError:
            return None, ("already_reported", 409)
    return report, None


def record_decision(request, report_id_raw, action_raw, rationale_raw):
    report_id = parse_uuid(report_id_raw)
    if report_id is None:
        return None, ("report_not_found", 404)

    decision = DECISION_ACTIONS.get(action_raw) if isinstance(action_raw, str) else None
    if decision is None:
        return None, ("invalid_decision", 400)

    rationale = clean_text(rationale_raw, required=True)
    if rationale is None:
        return None, ("invalid_rationale", 400)

    review_id = (
        ReviewReport.objects.filter(pk=report_id).values_list("review_id", flat=True).first()
    )
    if review_id is None:
        return None, ("report_not_found", 404)

    # Consistent lock ordering (Review -> ReviewReport) avoids deadlocks with report creation.
    review = Review.objects.select_for_update().filter(pk=review_id).first()
    if review is None:
        return None, ("report_not_found", 404)

    report = ReviewReport.objects.select_for_update().filter(pk=report_id).first()
    if report is None:
        return None, ("report_not_found", 404)

    if report.status != ReviewReport.Status.OPEN:
        return None, ("already_decided", 409)

    previous_status = review.status
    resulting_status = HIDDEN_STATUS if decision == ModerationDecision.Decision.HIDDEN else (
        Review.Status.PUBLISHED
    )
    if previous_status != Review.Status.PUBLISHED:
        return None, ("already_decided", 409)

    now = timezone.now()
    if decision == ModerationDecision.Decision.HIDDEN:
        review.status = HIDDEN_STATUS
        review.save(update_fields=["status", "updated_at"])

    ReviewReport.objects.filter(review=review, status=ReviewReport.Status.OPEN).update(
        status=ReviewReport.Status.RESOLVED,
        resolution=decision,
        resolved_by=request.identity,
        resolved_at=now,
        rationale=rationale,
        updated_at=now,
    )
    record = ModerationDecision.objects.create(
        review=review,
        report=report,
        actor=request.identity,
        decision=decision,
        previous_status=previous_status,
        resulting_status=resulting_status,
        rationale=rationale,
    )
    audit.record(
        request,
        f"review_report_{decision}",
        restaurant_id=review.restaurant_id,
        before={"state": previous_status},
        after={"state": resulting_status},
        reason=rationale,
        status=200,
    )
    return record, None
