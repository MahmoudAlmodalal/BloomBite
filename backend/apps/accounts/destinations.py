"""Stateless manual confirmation, independent of geocoding and serviceability."""

import json
import re
from decimal import Decimal

from django.core.signing import BadSignature, TimestampSigner
from django.http import JsonResponse
from django.urls import path

from .core import endpoint, error


def _coordinate(raw, limit):
    if not isinstance(raw, str) or not re.fullmatch(r"-?[0-9]{1,3}(?:\.[0-9]{1,6})?", raw):
        raise ValueError("invalid_coordinates")
    value = Decimal(raw)
    if abs(value) > limit:
        raise ValueError("invalid_coordinates")
    return format(value, ".6f")


def _destination(data):
    address = data.get("address")
    instructions = data.get("instructions", "")
    if not isinstance(address, str) or not 1 <= len(address.strip()) <= 250:
        raise ValueError("invalid_address")
    if not isinstance(instructions, str) or len(instructions.strip()) > 500:
        raise ValueError("invalid_instructions")
    for field, value in (("address", address), ("instructions", instructions)):
        if "\x00" in value or re.search(r"[\ud800-\udfff]", value):
            raise ValueError(f"invalid_{field}")
    return {
        "address": address.strip(),
        "instructions": instructions.strip(),
        "latitude": _coordinate(data.get("latitude"), 90),
        "longitude": _coordinate(data.get("longitude"), 180),
    }


def _signer(destination):
    # Bind the signature to the exact canonical input without putting it in the token.
    return TimestampSigner(salt="delivery.destination:" + json.dumps(destination, sort_keys=True))


def validate_destination(payload):
    """Return only the confirmed fields for saving or evaluating coverage."""
    token = payload.get("confirmation") if isinstance(payload, dict) else None
    if isinstance(token, str) and token.isascii() and len(token) <= 128:
        destination = _destination(payload)
        try:
            if _signer(destination).unsign(token, max_age=1800) == "point":
                return destination
        except BadSignature:
            pass
    raise ValueError("unconfirmed_destination")


@endpoint()
def confirm(request):
    try:
        destination = _destination(request.data)
    except ValueError as exc:
        return error(str(exc))
    token = _signer(destination).sign("point")
    return JsonResponse({"destination": {**destination, "confirmation": token}})


urlpatterns = [path("delivery/confirm", confirm)]
