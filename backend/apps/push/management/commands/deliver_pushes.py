from django.core.management.base import BaseCommand, CommandError

from apps.push.services import deliver_due_pushes


class Command(BaseCommand):
    help = "Retry due push alert deliveries on the active push channel."

    def add_arguments(self, parser):
        parser.add_argument("--limit", type=int, default=100)
        parser.add_argument("--include-failed", action="store_true")
        parser.add_argument("--include-deferred", action="store_true")

    def handle(self, *args, **options):
        limit = options["limit"]
        if limit < 1:
            raise CommandError("limit must be at least 1")
        counts = deliver_due_pushes(
            limit=limit,
            include_failed=options["include_failed"],
            include_deferred=options["include_deferred"],
        )
        self.stdout.write(
            " ".join(f"{key}={counts[key]}" for key in sorted(counts))
        )
        if counts["failed"] > 0:
            raise CommandError(f"{counts['failed']} push delivery(s) failed")
