from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_email
from django.db import IntegrityError, OperationalError, transaction

from apps.accounts.core import revoke_all
from apps.accounts.models.core import Grant, User
from apps.accounts.models.staff import BootstrapAttempt


class Command(BaseCommand):
    help = "Grant the first platform administrator to a verified existing account once."

    def add_arguments(self, parser):
        parser.add_argument("email")
        parser.add_argument("--operator", required=True)

    def handle(self, *args, email, operator, **options):
        email = email.strip().lower()
        operator = operator.strip()
        if not operator or len(operator) > 255:
            raise CommandError("Supply an operator identifier.")
        try:
            validate_email(email)
        except ValidationError as exc:
            raise CommandError("Supply an account email address.") from exc

        # Persist failed attempts even when the grant transaction rolls back.
        attempt = BootstrapAttempt.objects.create(operator=operator, email=email)
        try:
            with transaction.atomic():
                user = User.objects.select_for_update().filter(email=email).first()
                attempt.principal = user
                if not user or not user.is_active or not user.is_verified or user.closed_at:
                    raise CommandError("Verify an active account before bootstrap.")
                if Grant.objects.filter(role="platform").exists():
                    raise CommandError("A platform grant already exists.")
                # The unique success constraint arbitrates simultaneous bootstrap commands.
                attempt.succeeded = True
                attempt.save(update_fields=["principal", "succeeded"])
                Grant.objects.create(user=user, role="platform", can_manage=True)
                revoke_all(user)
        except CommandError:
            attempt.save(update_fields=["principal"])
            raise
        except IntegrityError as exc:
            attempt.save(update_fields=["principal"])
            raise CommandError("Bootstrap already completed.") from exc
        except OperationalError as exc:
            if getattr(exc.__cause__, "sqlstate", None) != "40001":
                raise
            raise CommandError("Account changed during bootstrap. Verify and retry.") from exc
        self.stdout.write("Platform grant created. Sign in and enroll an authenticator.")
