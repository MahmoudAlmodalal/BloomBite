import re

from django.db import transaction
from rest_framework.response import Response

from ..selectors.discovery import (
    SORT_OPTIONS,
    coordinate,
    parse_price,
    search_targets_page,
)
from .catalog import CatalogView

_MAX_QUERY = 80
_DEFAULT_LIMIT = 20
_MAX_LIMIT = 50
_MAX_OFFSET = 10000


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

        min_price = max_price = None
        raw_min_price = request.query_params.get("min_price")
        raw_max_price = request.query_params.get("max_price")
        try:
            if raw_min_price is not None:
                min_price = parse_price(raw_min_price)
            if raw_max_price is not None:
                max_price = parse_price(raw_max_price)
        except ValueError:
            return self.error(400, "invalid_price")
        if min_price is not None and max_price is not None and min_price > max_price:
            return self.error(400, "invalid_price")

        raw_sort = request.query_params.get("sort")
        if raw_sort is None:
            sort = "relevance"
        elif raw_sort not in SORT_OPTIONS:
            return self.error(400, "invalid_sort")
        else:
            sort = raw_sort

        raw_limit = request.query_params.get("limit")
        if raw_limit is None:
            limit = _DEFAULT_LIMIT
        elif not re.fullmatch(r"[1-9][0-9]?", raw_limit) or int(raw_limit) > _MAX_LIMIT:
            return self.error(400, "invalid_limit")
        else:
            limit = int(raw_limit)

        raw_offset = request.query_params.get("offset")
        if raw_offset is None:
            offset = 0
        elif not re.fullmatch(r"0|[1-9][0-9]{0,4}", raw_offset) or int(raw_offset) > _MAX_OFFSET:
            return self.error(400, "invalid_offset")
        else:
            offset = int(raw_offset)

        return Response(
            search_targets_page(
                query,
                latitude=latitude,
                longitude=longitude,
                min_price=min_price,
                max_price=max_price,
                sort=sort,
                limit=limit,
                offset=offset,
            )
        )
