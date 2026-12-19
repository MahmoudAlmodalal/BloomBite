"""Private, customer-scoped address book."""

from django.db import transaction
from django.db.models import F
from django.http import JsonResponse
from django.urls import path
from django.utils import timezone

from .core import endpoint, error
from .destinations import validate_destination
from .models import LoginSession, SavedAddress, User


def address_error(code):
    status = {"address_changed": 409, "address_not_found": 404, "unauthorized": 401}
    return error(code, status.get(code, 400))


def _book(request):
    # Bind every read and write to a currently active customer workspace.
    session = request.login_session
    active = LoginSession.objects.select_for_update().filter(
        pk=session.pk,
        user=request.identity,
        user__is_active=True,
        user__is_verified=True,
        user__closed_at=None,
        revoked_at=None,
        expires_at__gt=timezone.now(),
        grant_id=session.grant_id,
        grant__user=request.identity,
        grant__active=True,
        grant__role="customer",
    )
    if not active.exists():
        raise ValueError("unauthorized")
    return SavedAddress.objects.filter(owner=request.identity).order_by("id")


def _resolve(book, address_id, revision):
    if type(address_id) is not int or not 0 < address_id < 2**31:
        raise ValueError("address_not_found")
    saved = book.select_for_update().filter(pk=address_id).first()
    if not saved:
        raise ValueError("address_not_found")
    if type(revision) is not int or saved.revision != revision:
        raise ValueError("address_changed")
    return saved


def saved_destination(request, address_id, revision):
    """Resolve a customer reference in the coverage decision's transaction."""
    saved = _resolve(_book(request), address_id, revision)
    return {
        "address": saved.address,
        "instructions": saved.instructions,
        "latitude": format(saved.latitude, ".6f"),
        "longitude": format(saved.longitude, ".6f"),
    }


def _change(book, owner, data):
    action = data.get("action")
    if action in ("remove", "default") and set(data) == {"action", "id", "revision"}:
        saved = _resolve(book, data["id"], data["revision"])
        if action == "remove":
            saved.delete()
            if saved.is_default:
                book.filter(pk=book.values("pk")[:1]).update(is_default=True)
        elif not saved.is_default:
            book.filter(is_default=True).update(is_default=False)
            saved.is_default = True
            saved.save(update_fields=["is_default"])
        return
    fields = {"action", "name", "destination"}
    if action == "update":
        fields |= {"id", "revision"}
    if action not in ("create", "update") or set(data) != fields:
        raise ValueError("invalid")
    name = data["name"]
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80:
        raise ValueError("invalid_name")
    if action == "create":
        saved = SavedAddress(owner=owner, is_default=not book.exists())
    else:
        saved = _resolve(book, data["id"], data["revision"])
        saved.revision += 1
    saved.name = name.strip()
    for field, value in validate_destination(data["destination"]).items():
        setattr(saved, field, value)
    saved.save()


@endpoint(method=("GET", "POST"), access="customer")
@transaction.atomic
def addresses(request):
    if request.GET:
        return error("invalid")
    try:
        if request.method == "POST":
            # Force concurrent REPEATABLE READ writers to retry instead of
            # picking a default using an old snapshot of the address book.
            User.objects.filter(pk=request.identity.pk).update(last_login=F("last_login"))
        book = _book(request)
        if request.method == "POST":
            _change(book, request.identity, request.data)
    except ValueError as exc:
        return address_error(str(exc))
    rows = book.values(
        "id", "name", "is_default", "revision", "address", "instructions", "latitude", "longitude"
    )
    return JsonResponse({"addresses": list(rows)})


urlpatterns = [path("account/addresses", addresses)]
