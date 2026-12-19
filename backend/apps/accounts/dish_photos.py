"""Only the image referenced by a currently visible dish is public."""

from urllib.parse import urlsplit

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import transaction
from django.http import HttpResponse, JsonResponse
from django.urls import path
from rest_framework.response import Response

from apps.catalog.models import DishPhoto, MenuItem, Restaurant
from apps.catalog.selectors.restaurants import visible_restaurants
from apps.catalog.services import menu
from apps.catalog.validators.catalog import validate_media_url
from apps.catalog.views.catalog import CatalogView

from .audit import record
from .core import endpoint, error, require_scope
from .images import normalized_jpeg


def _url(photo_id):
    return f"{settings.CATALOG_MEDIA_ORIGIN}/api/v1/photos/{photo_id}"


def _image(photo):
    response = HttpResponse(bytes(photo.jpeg), content_type="image/jpeg")
    response["X-Content-Type-Options"] = "nosniff"
    return response


class PublishedPhoto(CatalogView):
    @transaction.atomic
    def get(self, request, photo_id):
        photo = DishPhoto.objects.filter(pk=photo_id).first()
        if (
            not photo
            or not MenuItem.objects.filter(
                pk=photo.item_id,
                section__restaurant_id=photo.restaurant_id,
                section__restaurant__in=visible_restaurants(),
                section__is_visible=True,
                is_visible=True,
                image_url=_url(photo_id),
            ).exists()
        ):
            return Response(status=404)
        return _image(photo)


@endpoint(method=("GET", "POST"), access="restaurant")
@transaction.atomic
def draft_photo(request):
    denied = require_scope(request, "manager")
    if denied is not None:
        return denied
    read = request.method == "GET"
    data = request.GET if read else request.data
    fields = {"grant_id", "item_id"} if read else {"grant_id", "item_id", "revision"}
    if (
        set(data) != fields
        or not hasattr(data, "getlist")
        or any(len(data.getlist(key)) != 1 for key in fields)
    ):
        return error("invalid")
    scope = request.login_session.grant.restaurant_id
    if not read:
        if (
            request.GET
            or set(request.FILES) != {"photo"}
            or len(request.FILES.getlist("photo")) != 1
        ):
            return error("invalid")
        restaurant = Restaurant.objects.select_for_update().get(pk=scope)
    draft = menu.preview(scope)
    dish = next(
        (
            item
            for section in draft["sections"]
            for item in section["items"]
            if item["id"] == data["item_id"]
        ),
        None,
    )
    if dish is None:
        return error("not_found", 404)
    if read:
        url = dish["image_url"]
        if not url or not url.startswith(_url("")):
            return error("not_found", 404)
        photo = DishPhoto.objects.filter(
            restaurant_id=scope, item_id=dish["id"], pk=url.removeprefix(_url(""))
        ).first()
        return _image(photo) if photo else error("not_found", 404)

    if data["revision"] != str(draft["revision"]):
        return error("stale_revision", 409)
    photo = DishPhoto(restaurant=restaurant, item_id=dish["id"])
    dish["image_url"] = _url(photo.id)
    try:
        validate_media_url(dish["image_url"])
        if urlsplit(settings.CATALOG_MEDIA_ORIGIN).path or any(
            char in settings.CATALOG_MEDIA_ORIGIN for char in "?#"
        ):
            return error("media_unavailable", 503)
    except (ValidationError, ValueError):
        return error("media_unavailable", 503)
    try:
        photo.jpeg = normalized_jpeg(request.FILES["photo"])
    except ValueError:
        return error("invalid_photo")
    try:
        saved = menu.save_draft(restaurant, draft["revision"], draft["sections"])
    except menu.MenuError as exc:
        return error(exc.code, exc.status)
    photo.save(force_insert=True)
    record(request, "menu_photo", restaurant_id=scope, before=draft, after=saved)
    return JsonResponse(saved)


urlpatterns = [
    path("workspace/menu/photo", draft_photo),
    path("photos/<uuid:photo_id>", PublishedPhoto.as_view(), name="dishPhoto"),
]
