import json
import logging
from time import monotonic
from uuid import uuid4

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import InterfaceError, OperationalError
from django.utils.cache import patch_vary_headers
from rest_framework.exceptions import APIException
from rest_framework.response import Response
from rest_framework.views import APIView

from ..models import Restaurant
from ..selectors.restaurants import restaurant_menu, visible_restaurants
from ..serializers.catalog import MenuSerializer, RestaurantSerializer
from ..validators.catalog import validate_slug

logger = logging.getLogger("catalog")


class CatalogView(APIView):
    def initial(self, request, *args, **kwargs):
        self.started = monotonic()
        self.request_id = str(uuid4())
        if request.method not in self.allowed_methods:
            # DRF still needs the format when rendering the 405 after skipping initial negotiation.
            self.format_kwarg = self.get_format_suffix(**kwargs)
            self.http_method_not_allowed(request, *args, **kwargs)
        super().initial(request, *args, **kwargs)

    def error(self, status, code):
        return Response({"error": {"code": code, "request_id": self.request_id}}, status=status)

    def handle_exception(self, exc):
        if isinstance(exc, APIException) and 400 <= exc.status_code < 500:
            return super().handle_exception(exc)
        if isinstance(exc, (OperationalError, InterfaceError)):
            return self.error(503, "catalog_unavailable")
        return self.error(500, "internal_error")

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        if request.method == "GET":
            patch_vary_headers(response, ["Origin"])
            origin = request.headers.get("Origin", "")
            if (
                origin.startswith(("https://", "http://"))
                and origin in settings.CATALOG_CORS_ALLOWED_ORIGINS
            ):
                response["Access-Control-Allow-Origin"] = origin
        logger.log(
            logging.ERROR if response.status_code >= 500 else logging.INFO,
            json.dumps(
                {
                    "request_id": self.request_id,
                    "endpoint": request.resolver_match.url_name,
                    "status": response.status_code,
                    "duration_ms": round((monotonic() - self.started) * 1000, 2),
                }
            ),
        )
        return response


class RestaurantList(CatalogView):
    def get(self, request):
        return Response({"items": RestaurantSerializer(visible_restaurants(), many=True).data})


class RestaurantDetail(CatalogView):
    def get(self, request, slug):
        try:
            validate_slug(slug)
        except ValidationError:
            return self.error(400, "invalid_slug")
        if len(slug) > 80:
            return self.error(400, "invalid_slug")
        try:
            restaurant = restaurant_menu(slug)
        except Restaurant.DoesNotExist:
            return self.error(404, "restaurant_not_found")
        return Response(MenuSerializer(restaurant).data)
