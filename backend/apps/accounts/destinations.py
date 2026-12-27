"""Stateless manual confirmation, independent of geocoding and serviceability."""

import json
import math
import re
from decimal import Decimal
from pathlib import Path

from django.conf import settings
from django.core.signing import BadSignature, TimestampSigner
from django.http import JsonResponse
from django.urls import path

from .core import endpoint, error


def coordinate(raw, limit):
    if not isinstance(raw, str) or not re.fullmatch(r"-?[0-9]{1,3}(?:\.[0-9]{1,6})?", raw):
        raise ValueError("invalid_coordinates")
    value = Decimal(raw)
    if abs(value) > limit:
        raise ValueError("invalid_coordinates")
    return format(value, ".6f")


def _radians(latitude, longitude):
    return (
        math.radians(float(coordinate(latitude, 90))),
        math.radians(float(coordinate(longitude, 180))),
    )


def access_points():
    """Validate the entire index before admitting any destination."""
    index = Path(settings.DELIVERY_ACCESS_FILE)
    if not index.is_file() or (
        settings.DJANGO_ENV not in ("development", "test")
        and (index.name == "sample_access.json" or index.resolve().name == "sample_access.json")
    ):
        raise ValueError("invalid_access_index")
    with index.open(encoding="utf-8") as source:
        points = json.load(source)
    if not isinstance(points, list) or not points:
        raise ValueError("invalid_access_index")
    validated = []
    for point in points:
        if not isinstance(point, list) or len(point) != 2:
            raise ValueError("invalid_access_point")
        validated.append(_radians(*point))
    return validated


def check_access(destination):
    """Require a pilot-approved, road-accessible drop-off within 100 metres."""
    lat, lon = _radians(destination["latitude"], destination["longitude"])
    try:
        for north, east in access_points():
            # Compare the haversine of the central angle, including across the antimeridian.
            distance = math.sin((lat - north) / 2) ** 2 + (
                math.cos(lat) * math.cos(north) * math.sin((lon - east) / 2) ** 2
            )
            if distance <= math.sin(100 / (2 * 6_371_000)) ** 2:
                return None
    except (OSError, ValueError, TypeError, RuntimeError):
        return error("validation_unavailable", 503)
    return error("unroutable_point")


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
        "latitude": coordinate(data.get("latitude"), 90),
        "longitude": coordinate(data.get("longitude"), 180),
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
    denied = check_access(destination)
    if denied is not None:
        return denied
    token = _signer(destination).sign("point")
    return JsonResponse({"destination": {**destination, "confirmation": token}})


urlpatterns = [path("delivery/confirm", confirm)]
