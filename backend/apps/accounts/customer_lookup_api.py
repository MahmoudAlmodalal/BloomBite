"""Browser-only, CSRF-protected JSON API for exact masked customer lookup by support staff."""

from django.db import transaction
from django.http import JsonResponse
from django.urls import path

from . import audit, core
from .console import console_denial
from .models import User
from .platform import _identifier
from .validators import account_email

MAX_QUERY_LENGTH = 254
_ALLOWED_KEYS = frozenset({"grant_id", "query"})


def _private_json(payload: dict, status: int = 200) -> JsonResponse:
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


@core.endpoint(access="platform", method="POST")
@transaction.atomic
def customer_lookup(request):
    """Find a verified, non-closed active customer by exact ID or email with masked details."""
    denial = console_denial(request, "support")
    if denial is not None:
        return denial

    if request.GET:
        return core.error("invalid_query", 400)
    if set(request.data) - _ALLOWED_KEYS:
        return core.error("invalid_query", 400)

    raw_query = request.data.get("query")
    if not isinstance(raw_query, str):
        audit.record(request, "customer_lookup", status=400)
        return core.error("invalid_query", 400)

    query = raw_query.strip()
    if len(query) > MAX_QUERY_LENGTH:
        audit.record(request, "customer_lookup", status=400)
        return core.error("invalid_query", 400)

    user_id, email = _identifier(query), account_email(query)
    if not (user_id or email):
        audit.record(request, "customer_lookup", status=400)
        return core.error("invalid_query", 400)

    customers = User.objects.only("email", "phone", "is_active").filter(
        grants__role="customer", grants__active=True, closed_at=None, is_verified=True
    )
    customer = (customers.filter(pk=user_id) if user_id else customers.filter(email=email)).first()
    if not customer:
        audit.record(request, "customer_lookup", status=404)
        return core.error("not_found", 404)

    audit.record(request, "customer_lookup", target_user_id=customer.pk)
    digits = "".join(char for char in customer.phone if char.isdigit())
    return _private_json(
        {
            "customer_id": customer.pk,
            "active": bool(customer.is_active),
            "masked_email": customer.email[:1] + "***@***",
            "masked_phone": "***" + digits[-2:] if len(digits) > 2 else "—",
        }
    )


urlpatterns = [
    path("staff/customer-lookup", customer_lookup),
]
