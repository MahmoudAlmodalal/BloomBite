"""Send an authoritative snapshot to a configured alert receiver."""

import json
import os
from datetime import timedelta
from http.client import HTTPConnection, HTTPException, HTTPSConnection
from urllib.parse import urlsplit

from django.core.management.base import BaseCommand, CommandError
from django.db import DatabaseError
from django.utils import timezone

from apps.accounts.models.verification import EmailChallenge
from apps.alerts.monitoring import ORDER_REF, checkout_window
from apps.notifications.models import NotificationEvent
from apps.orders.models import Order, PaymentEvent, Trip
from apps.push.models import PushDelivery


def exchange(variable, payload=None):
    url = urlsplit(os.environ.get(variable, ""))
    local = url.scheme == "http" and url.hostname in ("127.0.0.1", "::1")
    if (
        not url.hostname
        or url.username is not None
        or url.fragment
        or (url.scheme != "https" and not local)
    ):
        raise ValueError("Invalid monitor endpoint")
    connection = (HTTPConnection if local else HTTPSConnection)(url.hostname, url.port, timeout=3)
    try:
        if payload is None:
            connection.request("GET", "/health/ready")
        else:
            path = (url.path or "/") + (("?" + url.query) if url.query else "")
            connection.request("POST", path, payload, {"Content-Type": "application/json"})
        response = connection.getresponse()
        if payload is None:
            return response.status == 200 and json.loads(response.read(1024)).get("ready") is True
        return 200 <= response.status < 300
    finally:
        connection.close()


def backlog(now):
    cutoff = now - timedelta(minutes=5)
    queues = {
        "kitchen_overdue": Order.objects.filter(
            order_status="awaiting_acceptance", acceptance_deadline_at__lt=now
        ).values_list("reference", flat=True),
        "unassigned_deliveries": Trip.objects.filter(
            status=Trip.Status.UNASSIGNED, created_at__lte=cutoff
        ).values_list("order__reference", flat=True),
        "payment_review": PaymentEvent.objects.filter(needs_review=True)
        .values_list("attempt__order__reference", flat=True)
        .distinct(),
    }
    counts = {name: rows.count() for name, rows in queues.items()}
    counts["failed_jobs"] = (
        NotificationEvent.objects.filter(status=NotificationEvent.STATUS_FAILED).count()
        + PushDelivery.objects.filter(status=PushDelivery.STATUS_FAILED).count()
    )
    counts["stalled_jobs"] = (
        EmailChallenge.objects.filter(deliver_after__lte=cutoff).count()
        + NotificationEvent.objects.filter(
            status=NotificationEvent.STATUS_PENDING, next_attempt_at__lte=cutoff
        ).count()
        + PushDelivery.objects.filter(
            status=PushDelivery.STATUS_PENDING, next_attempt_at__lte=cutoff
        ).count()
    )
    refs = {
        name: [ref for ref in rows.order_by()[:5] if ORDER_REF.fullmatch(ref)]
        for name, rows in queues.items()
    }
    return counts, refs


class Command(BaseCommand):
    help = "Post an operational snapshot to BB_MONITOR_RECEIVER and print the same sanitized JSON."

    def handle(self, *args, **options):
        now = timezone.now()
        try:
            ready = exchange("BB_MONITOR_ORIGIN")
        except (OSError, HTTPException, ValueError, AttributeError):
            ready = False
        try:
            counts, refs = backlog(now)
        except DatabaseError:
            counts, refs = {}, {}
            ready = False
        active = [name for name, count in counts.items() if count]
        if not ready:
            active.append("readiness")
        request_ids = []
        try:
            checkout, request_ids = checkout_window(now.timestamp())
        except (ImportError, OSError, ValueError, TypeError, KeyError):
            active.append("telemetry_unavailable")
        else:
            counts.update(checkout)
            if checkout["checkout_failures"]:
                active.append("checkout_failures")
            if (checkout["checkout_p95_ms"] or 0) >= 2000:
                active.append("checkout_latency")
        report = {
            "at": now.isoformat(),
            "ready": ready,
            "active": active,
            "metrics": counts,
            "orders": refs,
            "requests": request_ids,
        }
        payload = json.dumps(report)
        self.stdout.write(payload)
        try:
            delivered = exchange("BB_MONITOR_RECEIVER", payload)
        except (OSError, HTTPException, ValueError):
            delivered = False
        if not delivered:
            raise CommandError("Alert delivery failed. Verify the configured receiver.")
