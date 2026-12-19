"""Management command to expire overdue awaiting_acceptance orders."""

from django.core.management.base import BaseCommand

from apps.orders.expiry import expire_overdue_orders


class Command(BaseCommand):
    help = "Expire orders that passed their restaurant acceptance deadline."

    def handle(self, *args, **options):
        count = expire_overdue_orders()
        self.stdout.write(f"Expired {count} overdue order(s).")
