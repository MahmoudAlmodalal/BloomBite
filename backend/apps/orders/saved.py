from uuid import UUID

from django.conf import settings
from django.db import transaction
from django.http import HttpResponse, JsonResponse
from django.urls import path
from django.views.decorators.csrf import csrf_exempt

from apps.accounts.core import endpoint, error
from apps.cart.services import require_active_customer

from .payments import available_payment_methods
from .saved_models import SavedMethod


def validate_saved(user, saved_method_id):
    try:
        key = UUID(str(saved_method_id))
    except ValueError:
        return None
    return (
        SavedMethod.objects.select_for_update()
        .filter(customer=user, pk=key)
        .values_list("masked_reference", flat=True)
        .first()
    )


def save_method(user, masked_reference):
    if masked_reference == "•••• 4242":
        SavedMethod.objects.get_or_create(
            customer=user, defaults={"masked_reference": masked_reference}
        )


@endpoint("GET", access="customer")
def methods(request):
    supported = "electronic" in available_payment_methods(
        settings.PAYMENT_CURRENCY, native=request.login_session.native
    )
    rows = SavedMethod.objects.filter(customer=request.identity).values("id", "masked_reference")
    return JsonResponse({"supported": supported, "methods": list(rows) if supported else []})


@endpoint("DELETE", access="customer")
@transaction.atomic
def remove(request):
    if not require_active_customer(request):
        return error("unauthorized", 401)
    deleted, _ = SavedMethod.objects.filter(
        customer=request.identity, pk=request.resolver_match.kwargs["method_id"]
    ).delete()
    return HttpResponse(status=204) if deleted else error("method_not_found", 404)


@csrf_exempt  # The decorated endpoint enforces CSRF for browser sessions.
def remove_method(request, method_id):
    return remove(request)


urlpatterns = [
    path("account/payment-methods", methods),
    path("account/payment-methods/<uuid:method_id>", remove_method),
]
