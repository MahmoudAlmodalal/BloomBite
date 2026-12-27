"""Search an operator-provided place index without consulting customer addresses."""

import json
from pathlib import Path

from django.conf import settings
from django.http import JsonResponse
from django.urls import path
from django.utils.module_loading import import_string

from .core import endpoint, error
from .destinations import coordinate


def _label(place):
    label = place["label"].strip()
    if not 1 <= len(label) <= 250 or "\x00" in label:
        raise ValueError("invalid_label")
    label.encode("utf-8")
    return label


def _local_places():
    index = Path(settings.DELIVERY_PLACES_FILE)
    if not index.is_file():
        raise ValueError("invalid_index")
    with index.open(encoding="utf-8") as source:
        places = json.load(source)
    if not isinstance(places, list):
        raise TypeError("invalid_index")
    return places


def local_search(query):
    places = _local_places()
    needle = query.casefold()
    return (place for place in places if needle in _label(place).casefold())


def _result(place):
    return {
        "label": _label(place),
        "latitude": coordinate(place["latitude"], 90),
        "longitude": coordinate(place["longitude"], 180),
    }


def validate_geocoder():
    """Check configured local data or provider wiring without making a network call."""
    provider = import_string(settings.DELIVERY_GEOCODER)
    if not callable(provider):
        raise TypeError("invalid_provider")
    if provider is local_search and settings.DELIVERY_PLACES_FILE:
        for place in _local_places():
            _result(place)


@endpoint()
def search(request):
    query = request.data.get("query")
    if not isinstance(query, str) or not 1 <= len(query.strip()) <= 250:
        return error("invalid_query")
    try:
        provider = import_string(settings.DELIVERY_GEOCODER)
        results = [_result(place) for place in provider(query.strip())]
    except (ImportError, OSError, ValueError, TypeError, KeyError, AttributeError, RuntimeError):
        # A provider exception may include the raw address or coordinates.
        return error("lookup_unavailable", 503)
    return JsonResponse({"results": results})


urlpatterns = [path("delivery/search", search)]
