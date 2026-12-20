"""HTTP endpoints for localized help FAQs and private customer support cases."""

from django.db import IntegrityError, transaction
from django.db.models import Prefetch
from django.http import JsonResponse

from apps.accounts.core import endpoint, error
from apps.cart.services import require_active_customer
from apps.orders.models import Order

from .faqs import list_faqs
from .models import SupportCase, SupportMessage
from .services import (
    VALID_LOCALES,
    owned_order_for_update,
    parse_case_reference,
    parse_uuid,
    serialize_case,
    validate_create_payload,
)


def _public_messages_prefetch():
    return Prefetch(
        "messages",
        queryset=SupportMessage.objects.filter(
            visibility=SupportMessage.Visibility.PUBLIC
        ).order_by("created_at", "id"),
    )


def _parse_locale_query(request):
    values = request.GET.getlist("locale")
    if len(values) > 1:
        return None
    locale = values[0] if values else "ar"
    return locale if locale in VALID_LOCALES else None


def _parse_single_query(request, key):
    values = request.GET.getlist(key)
    if len(values) > 1:
        return False, None
    if not values:
        return True, None
    return True, values[0]


def handle_get_case(request, raw_reference):
    reference = parse_case_reference(raw_reference)
    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)

        if reference is None:
            return error("case_not_found", 404)

        case = (
            SupportCase.objects.select_related("order")
            .prefetch_related(_public_messages_prefetch())
            .filter(customer=request.identity, reference=reference)
            .first()
        )
        if case is None:
            return error("case_not_found", 404)

        payload = serialize_case(case)

    return JsonResponse(payload)


def handle_list_cases(request, raw_order=None):
    order_id = None
    if raw_order is not None:
        order_id = parse_uuid(raw_order)
        if order_id is None:
            return error("invalid_order_id", 400)

    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)

        qs = (
            SupportCase.objects.select_related("order")
            .prefetch_related(_public_messages_prefetch())
            .filter(customer=request.identity)
            .order_by("-created_at", "-id")
        )
        if order_id is not None:
            if not Order.objects.filter(pk=order_id, customer=request.identity).exists():
                return error("order_not_found", 404)
            qs = qs.filter(order_id=order_id)

        cases = [serialize_case(case) for case in qs]

    return JsonResponse({"cases": cases})


def handle_create_case(request):
    payload = validate_create_payload(request.data)
    if payload is None:
        return error("invalid_payload", 400)

    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)

        existing = (
            SupportCase.objects.select_related("order")
            .prefetch_related(_public_messages_prefetch())
            .filter(customer=request.identity, submission_key=payload["submission_key"])
            .first()
        )
        if existing is not None:
            if existing.request_fingerprint != payload["request_fingerprint"]:
                return error("conflict", 409)
            return JsonResponse({**serialize_case(existing), "replayed": True}, status=200)

        order = owned_order_for_update(request.identity, payload["order_id"])
        if order is None:
            return error("order_not_found", 404)

        try:
            with transaction.atomic():
                case = SupportCase.objects.create(
                    customer=request.identity,
                    order=order,
                    topic=payload["topic"],
                    subject=payload["subject"],
                    locale=payload["locale"],
                    submission_key=payload["submission_key"],
                    request_fingerprint=payload["request_fingerprint"],
                )
                SupportMessage.objects.create(
                    case=case,
                    author=request.identity,
                    author_role=SupportMessage.AuthorRole.CUSTOMER,
                    visibility=SupportMessage.Visibility.PUBLIC,
                    body=payload["message"],
                )
        except IntegrityError:
            concurrent = (
                SupportCase.objects.select_related("order")
                .prefetch_related(_public_messages_prefetch())
                .filter(customer=request.identity, submission_key=payload["submission_key"])
                .first()
            )
            if concurrent is None:
                return error("retry", 409)
            if concurrent.request_fingerprint != payload["request_fingerprint"]:
                return error("conflict", 409)
            return JsonResponse({**serialize_case(concurrent), "replayed": True}, status=200)

        case = (
            SupportCase.objects.select_related("order")
            .prefetch_related(_public_messages_prefetch())
            .get(pk=case.pk)
        )
        body = {**serialize_case(case), "replayed": False}

    return JsonResponse(body, status=201)


@endpoint(method="GET", access="public")
def faqs(request):
    locale = _parse_locale_query(request)
    if locale is None:
        return error("invalid_locale", 400)
    return JsonResponse(list_faqs(locale))


@endpoint(method=("GET", "POST"), access="customer")
def cases_collection(request):
    if request.method == "POST":
        return handle_create_case(request)
    ok_ref, raw_reference = _parse_single_query(request, "reference")
    ok_order, raw_order = _parse_single_query(request, "order")
    if not ok_ref or not ok_order:
        return error("invalid_query", 400)
    if raw_reference is not None and raw_order is not None:
        return error("invalid_query", 400)
    if raw_reference is not None:
        return handle_get_case(request, raw_reference)
    return handle_list_cases(request, raw_order)
