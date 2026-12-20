from django.core.management.base import BaseCommand, CommandError

from apps.notifications.services import deliver_due_events


class Command(BaseCommand):
    help = "Deliver a batch of pending notification events."

    def add_arguments(self, parser):
        parser.add_argument("--limit", type=int, default=100)
        parser.add_argument("--include-failed", action="store_true")
        parser.add_argument("--include-deferred", action="store_true")

    def handle(self, *args, **options):
        limit = options["limit"]
        if limit < 1:
            raise CommandError("--limit must be at least 1.")
        counts = deliver_due_events(
            limit=limit,
            include_failed=options["include_failed"],
            include_deferred=options["include_deferred"],
        )
        self.stdout.write(
            f"delivered={counts['delivered']} "
            f"already_delivered={counts['already_delivered']} "
            f"deferred={counts['deferred']} "
            f"locked={counts['locked']} "
            f"failed={counts['failed']}"
        )
        if counts["failed"]:
            raise CommandError(f"{counts['failed']} notification deliveries failed.")
