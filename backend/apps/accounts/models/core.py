from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.db import models
from django.db.models.functions import Lower


class UserManager(BaseUserManager):
    def create_user(self, email, password=None, **kwargs):
        user = self.model(email=email.strip().lower(), **kwargs)
        user.set_password(password)
        user.save(using=self._db)
        return user


class User(AbstractBaseUser):
    email = models.EmailField(unique=True)
    is_verified = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    closed_at = models.DateTimeField(null=True)
    name = models.CharField(max_length=150, blank=True)
    phone = models.CharField(max_length=32, blank=True)
    language = models.CharField(max_length=2, default="ar")
    theme = models.CharField(max_length=10, default="light")
    photo = models.BinaryField(null=True)
    objects = UserManager()
    USERNAME_FIELD = "email"

    class Meta:
        constraints = (models.UniqueConstraint(Lower("email"), name="unique_account_email"),)

    def save(self, *args, **kwargs):
        self.email = self.email.strip().lower()
        super().save(*args, **kwargs)


class ScopedRole(models.Model):
    """Invitations and grants share one restaurant access vocabulary."""

    member_role = models.CharField(max_length=12, blank=True, default="")

    class Meta:
        abstract = True
        constraints = (
            models.CheckConstraint(
                condition=(
                    models.Q(role="restaurant", member_role__in=("owner", "manager", "kitchen"))
                    | (~models.Q(role="restaurant") & models.Q(member_role=""))
                ),
                name="%(class)s_member_role",
            ),
        )

    def save(self, *args, **kwargs):
        if self.role == "restaurant" and not self.member_role:
            self.member_role = "kitchen"
        super().save(*args, **kwargs)


class GrantQuerySet(models.QuerySet):
    def active_members(self):
        return self.filter(
            role="restaurant",
            active=True,
            user__is_active=True,
            user__is_verified=True,
            user__closed_at=None,
        )


FINANCE_PERMISSIONS = (
    "cashier",
    "provider_reconcile",
    "settlement_prepare",
    "settlement_review",
    "payout_record",
    "payout_reconcile",
)


class Grant(ScopedRole):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="grants")
    role = models.CharField(max_length=16)
    restaurant = models.ForeignKey("catalog.Restaurant", null=True, on_delete=models.CASCADE)
    active = models.BooleanField(default=True)
    can_manage = models.BooleanField(default=False)
    operations = models.BooleanField(default=False)
    support = models.BooleanField(default=False)
    finance = models.BooleanField(default=False)
    cashier = models.BooleanField(default=False)
    provider_reconcile = models.BooleanField(default=False)
    settlement_prepare = models.BooleanField(default=False)
    settlement_review = models.BooleanField(default=False)
    payout_record = models.BooleanField(default=False)
    payout_reconcile = models.BooleanField(default=False)
    revision = models.PositiveBigIntegerField(default=1)
    objects = GrantQuerySet.as_manager()

    class Meta:
        constraints = (
            *ScopedRole.Meta.constraints,
            models.CheckConstraint(
                condition=models.Q(role="restaurant", restaurant__isnull=False)
                | models.Q(role__in=["customer", "platform", "driver"], restaurant__isnull=True),
                name="valid_grant_scope",
            ),
            models.UniqueConstraint(
                fields=["user", "role", "restaurant"], nulls_distinct=False, name="unique_grant"
            ),
        )

    def __str__(self):
        return f"{self.role} grant {self.pk}"


class LoginSession(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    grant = models.ForeignKey(Grant, null=True, on_delete=models.SET_NULL)
    mfa_verified = models.BooleanField(default=False)
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    native = models.BooleanField(default=False)
    token_digest = models.CharField(max_length=64, unique=True)

    def __str__(self):
        return f"Session {self.pk}"
