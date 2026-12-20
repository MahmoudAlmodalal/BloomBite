"""Canonical promotion campaigns and their immutable reviewed terms."""

from decimal import Decimal
from uuid import uuid4

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models

from .banner_models import Banner  # noqa: F401


class Campaign(models.Model):
    """A restaurant offer with versioned terms and explicit funding."""

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        SUBMITTED = "submitted", "Submitted"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        PAUSED = "paused", "Paused"

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    code = models.CharField(max_length=40, unique=True)
    restaurant = models.ForeignKey(
        "catalog.Restaurant", on_delete=models.PROTECT, related_name="promotion_campaigns"
    )
    status = models.CharField(max_length=16, choices=Status, default=Status.DRAFT)
    active_version = models.OneToOneField(
        "CampaignVersion",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="active_for",
    )
    revision = models.PositiveBigIntegerField(default=1)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="created_campaigns"
    )
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="reviewed_campaigns",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    decision_reason = models.CharField(max_length=500, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-updated_at", "-id")
        constraints = (
            models.UniqueConstraint(models.functions.Lower("code"), name="promotion_code_ci"),
            models.CheckConstraint(
                condition=models.Q(
                    status__in=("draft", "submitted", "approved", "rejected", "paused")
                ),
                name="promotion_campaign_status",
            ),
        )
        indexes = (
            models.Index(
                fields=["restaurant", "status", "-updated_at"], name="promo_campaign_rest_idx"
            ),
            models.Index(fields=["status", "-updated_at"], name="promo_campaign_status_idx"),
        )

    def __str__(self):
        return f"Campaign({self.code}, {self.status})"


class CampaignVersion(models.Model):
    """Terms for one review cycle. Once submitted, term fields are frozen."""

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        SUBMITTED = "submitted", "Submitted"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        SUPERSEDED = "superseded", "Superseded"

    class BenefitType(models.TextChoices):
        FIXED = "fixed", "Fixed amount"
        PERCENTAGE = "percentage", "Percentage"

    TERM_FIELDS = (
        "title_en",
        "title_ar",
        "terms_en",
        "terms_ar",
        "active_from",
        "active_until",
        "min_spend",
        "currency",
        "benefit_type",
        "benefit_value",
        "benefit_cap",
        "budget",
        "max_uses",
        "per_account_limit",
        "platform_funding_percent",
        "restaurant_funding_percent",
    )

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="versions")
    number = models.PositiveIntegerField()
    status = models.CharField(max_length=16, choices=Status, default=Status.DRAFT)
    title_en = models.CharField(max_length=120)
    title_ar = models.CharField(max_length=120)
    terms_en = models.TextField(max_length=2000)
    terms_ar = models.TextField(max_length=2000)
    active_from = models.DateTimeField()
    active_until = models.DateTimeField()
    min_spend = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal(0))
    currency = models.CharField(max_length=3)
    benefit_type = models.CharField(max_length=16, choices=BenefitType)
    benefit_value = models.DecimalField(max_digits=12, decimal_places=2)
    benefit_cap = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    budget = models.DecimalField(max_digits=12, decimal_places=2)
    max_uses = models.PositiveIntegerField(null=True, blank=True)
    per_account_limit = models.PositiveIntegerField(null=True, blank=True)
    platform_funding_percent = models.DecimalField(max_digits=5, decimal_places=2)
    restaurant_funding_percent = models.DecimalField(max_digits=5, decimal_places=2)
    eligible_restaurants = models.ManyToManyField(
        "catalog.Restaurant", blank=True, related_name="promotion_versions"
    )
    eligible_items = models.ManyToManyField(
        "catalog.MenuItem", blank=True, related_name="promotion_versions"
    )
    submitted_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="reviewed_campaign_versions",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    decision_reason = models.CharField(max_length=500, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("campaign", "number")
        constraints = (
            models.UniqueConstraint(fields=["campaign", "number"], name="promotion_version_number"),
            models.UniqueConstraint(
                fields=["campaign"],
                condition=models.Q(status="draft"),
                name="promotion_one_draft_version",
            ),
            models.UniqueConstraint(
                fields=["campaign"],
                condition=models.Q(status="submitted"),
                name="promotion_one_submitted_version",
            ),
            models.CheckConstraint(
                condition=models.Q(
                    status__in=("draft", "submitted", "approved", "rejected", "superseded")
                ),
                name="promotion_version_status",
            ),
            models.CheckConstraint(
                condition=models.Q(benefit_type__in=("fixed", "percentage")),
                name="promotion_version_benefit_type",
            ),
            models.CheckConstraint(
                condition=models.Q(active_until__gt=models.F("active_from")),
                name="promotion_version_window",
            ),
            models.CheckConstraint(
                condition=models.Q(min_spend__gte=0), name="promotion_version_min_spend"
            ),
            models.CheckConstraint(
                condition=models.Q(benefit_value__gt=0), name="promotion_version_benefit_value"
            ),
            models.CheckConstraint(
                condition=models.Q(budget__gt=0), name="promotion_version_budget"
            ),
            models.CheckConstraint(
                condition=models.Q(
                    platform_funding_percent__gte=0,
                    platform_funding_percent__lte=100,
                    restaurant_funding_percent__gte=0,
                    restaurant_funding_percent__lte=100,
                ),
                name="promotion_version_funding_range",
            ),
            models.CheckConstraint(
                condition=models.Q(
                    platform_funding_percent=100 - models.F("restaurant_funding_percent")
                ),
                name="promotion_fully_funded",
            ),
        )
        indexes = (
            models.Index(fields=["campaign", "status"], name="promo_version_campaign_idx"),
            models.Index(
                fields=["status", "active_from", "active_until"], name="promo_version_window_idx"
            ),
        )

    def __str__(self):
        return f"CampaignVersion({self.campaign_id}, v{self.number}, {self.status})"

    def save(self, *args, **kwargs):
        """Reviewed terms are historical records: only drafts may change their terms."""
        if not self._state.adding:
            stored = type(self).objects.filter(pk=self.pk).values("status", *self.TERM_FIELDS).get()
            if stored["status"] != self.Status.DRAFT and (
                self.status == self.Status.DRAFT
                or any(getattr(self, field) != stored[field] for field in self.TERM_FIELDS)
            ):
                raise ValidationError("Reviewed campaign terms are immutable.")
        super().save(*args, **kwargs)


class CampaignEvent(models.Model):
    """Immutable audit trail of drafts, reviews and pauses."""

    class Action(models.TextChoices):
        CREATED = "created", "Created"
        SAVED = "saved", "Saved"
        SUBMITTED = "submitted", "Submitted"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        PAUSED = "paused", "Paused"
        RESUMED = "resumed", "Resumed"

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="events")
    version = models.ForeignKey(
        CampaignVersion,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="events",
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="promotion_events",
    )
    action = models.CharField(max_length=16, choices=Action)
    from_status = models.CharField(max_length=16, blank=True, default="")
    to_status = models.CharField(max_length=16, blank=True, default="")
    reason = models.CharField(max_length=500, blank=True, default="")
    metadata = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at", "id")
        constraints = (
            models.CheckConstraint(
                condition=models.Q(
                    action__in=(
                        "created",
                        "saved",
                        "submitted",
                        "approved",
                        "rejected",
                        "paused",
                        "resumed",
                    )
                ),
                name="promotion_event_action",
            ),
        )
        indexes = (
            models.Index(fields=["campaign", "created_at"], name="promo_event_campaign_idx"),
        )

    def __str__(self):
        return f"CampaignEvent({self.campaign_id}, {self.action})"
