from django.db import transaction
from django.http import JsonResponse
from django.urls import path

from apps.catalog.services import menu

from .audit import record
from .core import endpoint, error, require_scope


@endpoint(method=("GET", "POST"), access="restaurant")
def workspace_menu(request):
    return _manage(request, publish=False)


@endpoint(access="restaurant")
def publish_menu(request):
    return _manage(request, publish=True)


@transaction.atomic
def _manage(request, *, publish):
    denied = require_scope(request, "manager")
    if denied is not None:
        return denied
    restaurant_id = request.login_session.grant.restaurant_id
    if request.method == "GET":
        if set(request.GET) != {"grant_id"}:
            return error("invalid")
        return JsonResponse(menu.preview(restaurant_id))
    fields = {"grant_id", "revision"}
    if not publish:
        fields.add("sections")
    if request.GET or set(request.data) != fields or request.content_type != "application/json":
        return error("invalid")
    try:
        result = menu.change(restaurant_id, request.data, publish=publish)
    except menu.MenuError as exc:
        return error(exc.code, exc.status)
    record(
        request,
        "menu_publish" if publish else "menu_save",
        restaurant_id=restaurant_id,
        before={"revision": request.data["revision"]},
        after=result,
    )
    return JsonResponse(result)


urlpatterns = [
    path("workspace/menu", workspace_menu),
    path("workspace/menu/publish", publish_menu),
]
