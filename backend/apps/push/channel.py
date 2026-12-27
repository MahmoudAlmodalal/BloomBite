"""Push delivery channel boundary.

Only local development and tests have a channel. Deployed environments
retain their inbox until an approved live integration is available.
"""

import logging

from django.conf import settings

logger = logging.getLogger("push")


class PushChannelError(Exception):
    """Sanitized channel failure."""

    def __init__(self, code: str = "delivery_failed", *, retryable: bool = True):
        super().__init__(code)
        self.code = code
        self.retryable = retryable


def delivery_enabled() -> bool:
    return settings.DJANGO_ENV in ("development", "test")


class TestPushChannel:
    """In-process test channel that never sends to external FCM/APNs/WebPush endpoints."""

    name = "test"
    credentials_approved = False
    consent_approved = False

    def send(self, payload: dict) -> str:
        if not delivery_enabled():
            raise PushChannelError("channel_disabled", retryable=False)
        delivery_id = str(payload["delivery_id"])
        logger.info(
            "Test push dispatched delivery=%s category=%s channel=%s",
            delivery_id,
            payload.get("category"),
            self.name,
        )
        return f"test:{delivery_id}"


_TEST_CHANNEL = TestPushChannel()


def get_channel() -> TestPushChannel:
    return _TEST_CHANNEL


def channel_status() -> dict[str, str | bool]:
    channel = get_channel()
    return {
        "channel": channel.name,
        **({} if delivery_enabled() else {"delivery_enabled": False}),
        "credentials_approved": channel.credentials_approved,
        "consent_approved": channel.consent_approved,
    }


def send_push(payload: dict) -> str:
    return get_channel().send(payload)
