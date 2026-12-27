import json
from datetime import timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer
from io import StringIO
from threading import Thread
from typing import ClassVar

import pytest
from django.core.management import CommandError, call_command
from django.http import JsonResponse
from django.urls import path
from django.utils import timezone

from apps.accounts.models.verification import EmailChallenge
from apps.alerts.tests.test_alerts import _make_order, _make_restaurant, _make_user
from apps.notifications.models import NotificationEvent
from apps.orders.models import PaymentAttempt, PaymentEvent, Trip

pytestmark = pytest.mark.django_db


@pytest.fixture
def receiver(monkeypatch, tmp_path):
    class Receiver(BaseHTTPRequestHandler):
        ready = True
        status = 204
        messages: ClassVar[list] = []

        def do_GET(self):
            self.send_response(200 if self.ready and self.path == "/health/ready" else 503)
            self.end_headers()
            self.wfile.write(json.dumps({"ready": self.ready}).encode())

        def do_POST(self):
            assert self.path == "/alerts"
            self.messages.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
            self.send_response(self.status)
            self.end_headers()

    with HTTPServer(("127.0.0.1", 0), Receiver) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        origin = f"http://127.0.0.1:{server.server_port}"
        monkeypatch.setenv("BB_MONITOR_RECEIVER", origin + "/alerts")
        monkeypatch.setenv("BB_MONITOR_ORIGIN", origin)
        events = tmp_path / "checkout.jsonl"
        events.touch()
        monkeypatch.setenv("BB_CHECKOUT_TELEMETRY", str(events))
        try:
            yield Receiver
        finally:
            server.shutdown()
            thread.join()


def sample(receiver):
    output = StringIO()
    call_command("monitor_marketplace", stdout=output)
    assert receiver.messages[-1] == json.loads(output.getvalue())
    return receiver.messages[-1]


def test_on_call_receives_active_and_clear_signals_without_payloads(receiver):
    customer = _make_user("private@example.test")
    cafe = _make_restaurant("cafe")
    now = timezone.now()
    order = _make_order(customer, cafe, acceptance_deadline_at=now - timedelta(minutes=1))
    accepted = _make_order(customer, cafe, order_status="accepted")
    trip = Trip.objects.create(order=accepted)
    Trip.objects.filter(pk=trip.pk).update(created_at=now - timedelta(minutes=6))
    attempt = PaymentAttempt.objects.create(
        order=accepted,
        method="electronic",
        amount="1.00",
        currency="ILS",
        expires_at=now,
    )
    event = PaymentEvent.objects.create(
        attempt=attempt,
        kind="lookup",
        outcome="mismatch",
        needs_review=True,
    )
    job = NotificationEvent.objects.create(
        recipient=customer,
        kind="test",
        event_key="unique",
        status="failed",
        last_error="Sensitive provider response",
    )
    receiver.ready = False
    message = sample(receiver)
    assert set(message["active"]) == {
        "readiness",
        "kitchen_overdue",
        "unassigned_deliveries",
        "payment_review",
        "failed_jobs",
    }
    assert message["metrics"]["failed_jobs"] == 1
    assert message["orders"]["kitchen_overdue"] == [order.reference]
    assert message["orders"]["payment_review"] == [accepted.reference]
    assert message["orders"]["unassigned_deliveries"] == [accepted.reference]
    for private in ("private@example.test", "Sensitive provider response", "Secret note"):
        assert private not in json.dumps(message)

    receiver.ready = True
    order.order_status = "expired"
    order.save()
    trip.status = Trip.Status.ASSIGNED
    trip.save()
    event.needs_review = False
    event.save()
    job.status = "delivered"
    job.save()
    assert sample(receiver)["active"] == []


def checkout(request):
    if request.GET.get("fail"):
        return JsonResponse({"reason": "card data"}, status=503)
    return JsonResponse({"reference": "BB-1234ABCD", "note": "private note"}, status=201)


urlpatterns = [path("api/v1/account/orders", checkout)]


@pytest.mark.urls(__name__)
def test_checkout_failure_and_request_correlation(receiver, settings, client, tmp_path):
    settings.MIDDLEWARE = ["apps.alerts.monitoring.CheckoutTelemetry"]
    url = "/api/v1/account/orders"
    submitted = client.post(url, {"address": "private address"}, HTTP_X_REQUEST_ID="untrusted")
    failed = client.post(url + "?fail=private", HTTP_AUTHORIZATION="Bearer secret")
    assert submitted["X-Request-ID"] != failed["X-Request-ID"]
    report = sample(receiver)
    assert report["metrics"]["checkout_failures"] == 1
    assert report["metrics"]["checkout_requests"] == 2
    assert report["metrics"]["checkout_p95_ms"] >= 0
    assert report["active"] == ["checkout_failures"]
    assert report["requests"] == [failed["X-Request-ID"]]
    log = (tmp_path / "checkout.jsonl").read_text()
    assert submitted["X-Request-ID"] in log and "BB-1234ABCD" in log
    for value in ("private", "secret", "untrusted", "card data"):
        assert value not in log + json.dumps(report)


def test_latency_and_failure_window_expires_and_snapshot_detects_bad_input(receiver, tmp_path):
    events = tmp_path / "checkout.jsonl"
    event = {"at": int(timezone.now().timestamp()), "ms": 2000, "id": "a" * 32, "status": 500}
    events.write_text(json.dumps(event))
    assert set(sample(receiver)["active"]) == {"checkout_latency", "checkout_failures"}
    event["at"] -= 301
    events.write_text(json.dumps(event))
    recovered = sample(receiver)
    assert recovered["active"] == []
    assert recovered["metrics"]["checkout_p95_ms"] is None
    events.write_text('{"at": 123, "id": "bad value"}\n' + "not json")
    assert sample(receiver)["active"] == ["telemetry_unavailable"]


@pytest.mark.parametrize("status", [302, 500])
def test_receiver_cannot_silently_drop_or_redirect_alerts(receiver, status):
    receiver.status = status
    with pytest.raises(CommandError, match="Alert delivery failed"):
        sample(receiver)
    assert len(receiver.messages) == 1


def test_monitor_rejects_non_loopback_http_and_redacts_url(receiver, monkeypatch):
    monkeypatch.setenv("BB_MONITOR_RECEIVER", "http://example.test/alerts?token=private")
    with pytest.raises(CommandError, match="Alert delivery failed") as error:
        sample(receiver)
    assert "private" not in str(error.value)


@pytest.mark.urls(__name__)
def test_unavailable_telemetry_cannot_break_placed_order(receiver, settings, client, tmp_path):
    settings.MIDDLEWARE = ["apps.alerts.monitoring.CheckoutTelemetry"]
    (tmp_path / "checkout.jsonl").unlink()
    response = client.post("/api/v1/account/orders")
    assert response.status_code == 201
    assert sample(receiver)["active"] == ["telemetry_unavailable"]


def test_detects_stalled_workers_before_terminal_failure(receiver):
    customer = _make_user("private@example.test")
    now = timezone.now()
    past_due = now - timedelta(minutes=6)
    job = NotificationEvent.objects.create(
        recipient=customer,
        kind="test",
        event_key="queue",
        next_attempt_at=past_due,
    )
    email = EmailChallenge.objects.create(
        email=customer.email,
        purpose="register",
        pending_delivery=b"private",
        expires_at=now + timedelta(minutes=5),
        window_start=past_due,
        deliver_after=past_due,
    )
    report = sample(receiver)
    assert report["active"] == ["stalled_jobs"]
    assert report["metrics"]["stalled_jobs"] == 2
    assert "private" not in json.dumps(report)
    job.status = "delivered"
    job.save()
    email.deliver_after = None
    email.save()
    assert sample(receiver)["active"] == []
