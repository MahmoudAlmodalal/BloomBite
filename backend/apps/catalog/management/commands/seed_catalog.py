from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError

from ...services.seed import seed_catalog


class Command(BaseCommand):
    help = "Insert missing Samboro Ramen sample records in development or test."

    def handle(self, *args, **options):
        try:
            created = seed_catalog()
        except ValidationError as exc:
            raise CommandError("; ".join(exc.messages)) from exc
        self.stdout.write(f"Created {created} catalog records.")
