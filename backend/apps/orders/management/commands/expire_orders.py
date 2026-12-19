"""Management command to expire overdue orders and trip offers."""

from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.orders.expiry import expire_overdue_orders
from apps.orders.models import TripOffer
from apps.orders.offers import expire_offers


class Command(BaseCommand):
    help = "Expire unanswered restaurant orders and driver offers past their deadlines."

    def handle(self, *args, **options):
        count = expire_overdue_orders()
        self.stdout.write(f"Expired {count} overdue order(s).")
        offers = expire_offers(TripOffer.objects.all(), timezone.now())
        self.stdout.write(f"Expired {offers} trip offer(s).")
