import re

from django.db import transaction
from rest_framework.response import Response

from ..selectors.discovery import coordinate, search_targets
from .catalog import CatalogView

_MAX_QUERY = 80
_DEFAULT_LIMIT = 20
_MAX_LIMIT = 50


def _clean_query(value):
    if not isinstance(value, str) or "\x00" in value:
        return None
    term = " ".join(value.split())
    if not term or len(term) > _MAX_QUERY:
        return None
    return term


class DiscoverySearch(CatalogView):
    @transaction.atomic
    def get(self, request):
        query = _clean_query(request.query_params.get("q"))
        if query is None:
            return self.error(400, "invalid_query")

        latitude = longitude = None
        raw_latitude = request.query_params.get("latitude")
        raw_longitude = request.query_params.get("longitude")
        if (raw_latitude is None) != (raw_longitude is None):
            return self.error(400, "invalid_location")
        if raw_latitude is not None:
            try:
                latitude = coordinate(raw_latitude, 90)
                longitude = coordinate(raw_longitude, 180)
            except ValueError:
                return self.error(400, "invalid_location")

        raw_limit = request.query_params.get("limit")
        if raw_limit is None:
            limit = _DEFAULT_LIMIT
        elif not re.fullmatch(r"[1-9][0-9]*", raw_limit) or int(raw_limit) > _MAX_LIMIT:
            return self.error(400, "invalid_limit")
        else:
            limit = int(raw_limit)

        return Response(
            {"items": search_targets(query, latitude=latitude, longitude=longitude, limit=limit)}
        )
