import re
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from unittest.mock import patch

import pytest
from django.core.mail.backends.locmem import EmailBackend
from django.core.management import CommandError, call_command
from django.db import connections
from django.test import Client
from django.utils import timezone

pytestmark = pytest.mark.django_db(transaction=True)

EMAIL = "reader@example.org"
PASSWORD = "original-example!751"
NEW_PASSWORD = "new-example!629"
SESSION = "/api/v1/auth/session"


def submit(client, action, email=EMAIL, **values):
    return client.post(
        f"/api/v1/auth/{action}",
        {"email": email, **values},
        content_type="application/json",
    )


def delivered(mailoutbox):
    message = mailoutbox[-1]
    assert message.to == [EMAIL]
    return re.search(r"\b\d{6}\b", message.body)[0]


def register(client, mailoutbox):
    assert submit(client, "register", password=PASSWORD).status_code == 200
    code = delivered(mailoutbox)
    assert submit(client, "verify", code=code, password=PASSWORD).status_code == 200
    return code


def test_registration_delivers_customer_only_once(client, mailoutbox, caplog):
    extra = {"role": "platform", "restaurant_id": 42, "grants": ["driver"]}
    response = submit(client, "register", EMAIL.upper(), password=PASSWORD, **extra)
    assert response.status_code == 200
    code = delivered(mailoutbox)
    assert submit(client, "login", password=PASSWORD).status_code == 401
    # A code cannot activate an account with a password chosen by someone else.
    assert submit(client, "verify", code=code, password=NEW_PASSWORD).status_code == 400
    assert submit(client, "verify", code=code, password=PASSWORD, **extra).status_code == 200
    assert submit(client, "verify", code=code, password=PASSWORD).status_code == 400
    assert client.get(SESSION).status_code == 401
    assert submit(client, "login", password=PASSWORD).status_code == 200
    assert [g["role"] for g in client.get(SESSION).json()["grants"]] == ["customer"]
    assert code not in caplog.text and PASSWORD not in caplog.text


@pytest.mark.parametrize("action", ["register", "resend", "recover"])
def test_neutral_requests_and_delivery_limits(client, mailoutbox, action):
    register(client, mailoutbox)
    other = "unknown@example.org"
    # Give the other address the same request history, without verifying.
    submit(client, "register", other, password=PASSWORD)
    for _ in range(6):
        first = submit(client, action, password=NEW_PASSWORD)
        second = submit(client, action, other, password=NEW_PASSWORD)
        assert (first.status_code, first.json()) == (second.status_code, second.json())
    assert first.status_code == 429
    assert submit(client, "login", password=PASSWORD).status_code == 200


@pytest.mark.parametrize("action", ["verify", "reset"])
def test_expiry_replacement_and_attempt_limits(client, mailoutbox, action):
    if action == "reset":
        register(client, mailoutbox)
    resend = "resend" if action == "verify" else "recover"
    submit(client, "register" if action == "verify" else "recover", password=PASSWORD)
    old = delivered(mailoutbox)

    def redeem(code):
        return submit(client, action, code=code, password=PASSWORD)

    with patch("django.utils.timezone.now", return_value=timezone.now() + timedelta(minutes=11)):
        assert redeem(old).json()["error"] == "expired"
    submit(client, resend)
    superseded = delivered(mailoutbox)
    submit(client, resend)
    current = delivered(mailoutbox)
    assert redeem(superseded).status_code == 400
    wrong = "123456" if current != "123456" else "654321"
    for _ in range(4):
        assert redeem(wrong).status_code in (400, 429)
    assert redeem(current).status_code == 429
    submit(client, resend)
    assert redeem(delivered(mailoutbox)).status_code == 200


def test_recovery_revokes_all_devices(client, mailoutbox, caplog):
    registration_code = register(client, mailoutbox)
    assert submit(client, "login", password=PASSWORD).status_code == 200
    token = submit(Client(), "native-login", password=PASSWORD).json()["token"]
    native = Client(HTTP_AUTHORIZATION=f"Bearer {token}")
    assert native.get(SESSION).status_code == 200
    recovery = Client()
    assert (
        submit(recovery, "reset", code=registration_code, password=NEW_PASSWORD).status_code == 400
    )
    submit(recovery, "recover")
    code = delivered(mailoutbox)
    assert submit(recovery, "reset", code=code, password=NEW_PASSWORD).status_code == 200
    assert submit(recovery, "reset", code=code, password=PASSWORD).status_code == 400
    assert client.get(SESSION).status_code == native.get(SESSION).status_code == 401
    assert submit(recovery, "login", password=PASSWORD).status_code == 401
    assert submit(recovery, "login", password=NEW_PASSWORD).status_code == 200
    assert code not in caplog.text and NEW_PASSWORD not in caplog.text


def test_simultaneous_reset_only_succeeds_once(client, mailoutbox):
    register(client, mailoutbox)
    submit(client, "recover")
    code = delivered(mailoutbox)

    def redeem(password):
        try:
            return submit(Client(), "reset", code=code, password=password).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        first, second = sorted(pool.map(redeem, [NEW_PASSWORD, PASSWORD]))
        assert first == 200 and second in (400, 409)


def test_invalid_registration_data_does_not_send(client, mailoutbox):
    too_long = "a" * 64 + "@" + ".".join(["b" * 63] * 3) + ".org"
    for email, password in [(too_long, PASSWORD), (EMAIL, "short"), (None, PASSWORD)]:
        assert submit(client, "register", email, password=password).status_code == 400
    assert not mailoutbox


class DelayedMailBackend(EmailBackend):
    """Capture worker deliveries like SMTP, outside the HTTP request."""


class OfflineMailBackend(EmailBackend):
    def send_messages(self, email_messages):
        raise OSError("Mail delivery unavailable")


def test_worker_delivers_only_current_code_once_after_a_failure(client, mailoutbox, settings):
    settings.EMAIL_BACKEND = f"{__name__}.OfflineMailBackend"
    submit(client, "register", password=PASSWORD)
    submit(client, "resend")
    submit(client, "recover", "unknown@example.org")
    assert not mailoutbox
    with pytest.raises(CommandError):
        call_command("deliver_challenges")

    settings.EMAIL_BACKEND = f"{__name__}.DelayedMailBackend"
    call_command("deliver_challenges")
    assert not mailoutbox
    # A resend replaces an undelivered message and its retry schedule.
    submit(client, "resend")
    assert not mailoutbox
    call_command("deliver_challenges")
    call_command("deliver_challenges")
    assert len(mailoutbox) == 1
    assert (
        submit(client, "verify", code=delivered(mailoutbox), password=PASSWORD).status_code == 200
    )

    settings.ACCOUNT_CODE_TTL_SECONDS = 0
    submit(client, "recover")
    call_command("deliver_challenges")
    assert len(mailoutbox) == 1
