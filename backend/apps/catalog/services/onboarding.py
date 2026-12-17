import re

from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.utils import timezone

from ..models import Restaurant, RestaurantApplication
from ..selectors.restaurants import visible_restaurants
from ..validators.catalog import validate_slug

PUBLIC_FIELDS = ("name_ar", "name_en", "description_ar", "description_en")
PROFILE_FIELDS = (*PUBLIC_FIELDS, "email", "phone")


class OnboardingError(Exception):
    def __init__(self, code, status=400):
        super().__init__(code)
        self.code = code
        self.status = status


@transaction.atomic
def create_restaurant(slug):
    if not isinstance(slug, str) or len(slug) > 80:
        raise OnboardingError("invalid_slug")
    try:
        validate_slug(slug)
    except ValidationError as exc:
        raise OnboardingError("invalid_slug") from exc
    try:
        restaurant = Restaurant.objects.create(slug=slug)
    except IntegrityError as exc:
        raise OnboardingError("slug_taken", 409) from exc
    RestaurantApplication.objects.create(restaurant=restaurant)
    return restaurant


def ordering_eligible(restaurant):
    """Listing-level gate only. Order placement will need its own availability checks."""
    return visible_restaurants().filter(pk=restaurant.pk).exists()


def _application(restaurant):
    try:
        return restaurant.application
    except RestaurantApplication.DoesNotExist:
        # Also handle restaurants loaded directly from catalog fixtures.
        return RestaurantApplication(
            restaurant=restaurant,
            state="approved" if restaurant.is_visible else "draft",
            **{key: getattr(restaurant, key) for key in PUBLIC_FIELDS},
        )


def _complete(application):
    return all(getattr(application, key).strip() for key in PROFILE_FIELDS)


def _warnings(restaurant, application):
    warnings = []
    if not _complete(application):
        warnings.append("incomplete_profile")
    if not restaurant.grant_set.filter(
        role="restaurant",
        member_role="owner",
        active=True,
        user__is_active=True,
        user__is_verified=True,
        user__closed_at=None,
    ).exists():
        warnings.append("no_owner")
    if not restaurant.sections.filter(is_visible=True, items__is_visible=True).exists():
        warnings.append("no_menu")
    if not restaurant.is_visible:
        warnings.append("unpublished")
    if restaurant.suspended:
        warnings.append("suspended")
    warnings.append("ordering_unavailable")
    return warnings


def profile_data(restaurant):
    application = _application(restaurant)
    return {
        "id": str(restaurant.pk),
        "slug": restaurant.slug,
        "published": restaurant.is_visible,
        "suspended": restaurant.suspended,
        "state": application.state,
        "revision": application.revision,
        "reason": application.reason,
        "pending_publication": application.pending_publication,
        "warnings": _warnings(restaurant, application),
        **{key: getattr(application, key) for key in PROFILE_FIELDS},
    }


def _edit(application, fields):
    if not fields or set(fields) - set(PROFILE_FIELDS):
        raise OnboardingError("invalid_profile")
    for key, value in fields.items():
        if not isinstance(value, str) or "\x00" in value:
            raise OnboardingError("invalid_profile")
        value = value.strip()
        if (
            key == "phone"
            and value
            and (
                not re.fullmatch(r"\+?[0-9 ()-]{7,31}", value)
                or not 7 <= sum(c.isdigit() for c in value) <= 15
                or len(value) > 31
            )
        ):
            raise OnboardingError("invalid_phone")
        if key == "email" and value:
            try:
                validate_email(value)
            except ValidationError as exc:
                raise OnboardingError("invalid_email") from exc
            if len(value) > 254:
                raise OnboardingError("invalid_email")
        if key in PUBLIC_FIELDS and len(value) > (150 if key.startswith("name") else 4000):
            raise OnboardingError("invalid_profile")
        setattr(application, key, value)
    if application.state == "approved":
        application.state = "draft"
        application.pending_publication = False
        application.reviewer_id = application.reviewed_at = None


@transaction.atomic
def change_profile(restaurant, action, revision, fields, reason="", actor_id=None):
    # The parent row is shared by all writers, including the first application save.
    restaurant = Restaurant.objects.select_for_update().get(pk=restaurant.pk)
    application = _application(restaurant)
    if type(revision) is not int or revision != application.revision:
        raise OnboardingError("stale_revision", 409)
    if action != "save" and fields:
        raise OnboardingError("invalid_profile")
    if not isinstance(reason, str) or len(reason.strip()) > 500:
        raise OnboardingError("invalid_reason")
    if action in ("return", "unpublish", "suspend", "restore") and not reason.strip():
        raise OnboardingError("reason_required")
    if action == "save" and application.state != "submitted":
        _edit(application, fields)
    elif action == "submit" and application.state in ("draft", "returned"):
        if not _complete(application):
            raise OnboardingError("incomplete_profile")
        application.state = "submitted"
        application.reason = ""
        application.reviewer_id = application.reviewed_at = None
    elif action in ("approve", "return") and application.state == "submitted":
        application.state = "approved" if action == "approve" else "returned"
        application.reason = reason.strip() if action == "return" else ""
        application.reviewer_id = actor_id
        application.reviewed_at = timezone.now()
        application.pending_publication = action == "approve"
    elif (
        action == "publish"
        and application.state == "approved"
        and application.pending_publication
        and not restaurant.suspended
    ):
        for key in PUBLIC_FIELDS:
            setattr(restaurant, key, getattr(application, key))
        restaurant.is_visible = True
        application.pending_publication = False
    elif action == "suspend" and not restaurant.suspended:
        restaurant.suspended = True
    elif action == "restore" and restaurant.suspended:
        restaurant.suspended = False
    elif action == "unpublish" and restaurant.is_visible:
        restaurant.is_visible = False
        application.pending_publication = application.state == "approved"
    else:
        raise OnboardingError("invalid_transition", 409)
    application.revision += 1
    application.save()
    restaurant.save()
    return profile_data(restaurant)
