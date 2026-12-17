from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from apps.accounts.models.verification import EmailChallenge
from apps.accounts.verification import deliver_challenge


class Command(BaseCommand):
    help = "Deliver a batch of queued account verification and recovery messages."

    def handle(self, *args, **options):
        due = EmailChallenge.objects.filter(deliver_after__lte=timezone.now()).order_by(
            "deliver_after", "pk"
        )
        failures = sum(not deliver_challenge(item) for item in due[:100])
        if failures:
            raise CommandError(f"{failures} deliveries deferred. Check sender configuration.")
