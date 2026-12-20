"""HTTP endpoints for localized help FAQs, private customer cases, and staff support APIs."""

from django.db import IntegrityError, transaction
from django.db.models import Prefetch
from django.http import JsonResponse

from apps.accounts import audit
from apps.accounts.console import console_denial
from apps.accounts.core import endpoint, error
from apps.cart.services import require_active_customer
from apps.orders.models import Order

from .faqs import list_faqs
from .models import SupportCase, SupportCaseEvent, SupportMessage
from .services import (
    VALID_LOCALES,
    owned_order_for_update,
    parse_case_reference,
    parse_uuid,
    serialize_case,
    validate_case_message_payload,
    validate_create_payload,
)
from .workflow import (
    record_created_event,
    run_customer_reopen,
    run_customer_reply,
    run_staff_action,
)

_ALLOWED_STAFF_ACTION_KEYS = {
    "grant_id",
    "reference",
    "action",
    "revision",
    "submission_key",
    "assignee_id",
    "reason",
    "status",
    "escalated_to",
    "body",
    "next_status",
    "outcome",
    "summary",
}


def _public_messages_prefetch():
    return Prefetch(
        "messages",
        queryset=SupportMessage.objects.filter(
            visibility=SupportMessage.Visibility.PUBLIC
        ).order_by("created_at", "id"),
    )


def _public_events_prefetch():
    return Prefetch(
        "events",
        queryset=SupportCaseEvent.objects.filter(
            visibility=SupportCaseEvent.Visibility.PUBLIC
        ).order_by("created_at", "id"),
    )


def _staff_case_qs():
    return SupportCase.objects.select_related(
        "order", "assigned_to", "resolved_by"
    ).prefetch_related(
        Prefetch(
            "messages",
            queryset=SupportMessage.objects.select_related("author").order_by("created_at", "id"),
        ),
        Prefetch(
            "events",
            queryset=SupportCaseEvent.objects.select_related(
                "actor", "assignee", "previous_assignee"
            ).order_by("created_at", "id"),
        ),
    )


def _customer_case_qs(customer):
    return (
        SupportCase.objects.select_related("order")
        .prefetch_related(_public_messages_prefetch(), _public_events_prefetch())
        .filter(customer=customer)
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


def _parse_revision(raw):
    if isinstance(raw, bool):
        return None
    if isinstance(raw, int) and raw > 0:
        return raw
    if isinstance(raw, str) and raw.isascii() and raw.isdigit() and 0 < int(raw) < 2**63:
        return int(raw)
    return None


def handle_get_case(request, raw_reference):
    reference = parse_case_reference(raw_reference)
    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)

        if reference is None:
            return error("case_not_found", 404)

        case = _customer_case_qs(request.identity).filter(reference=reference).first()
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

        qs = _customer_case_qs(request.identity).order_by("-created_at", "-id")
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
            _customer_case_qs(request.identity)
            .filter(submission_key=payload["submission_key"])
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
                initial_msg = SupportMessage.objects.create(
                    case=case,
                    author=request.identity,
                    author_role=SupportMessage.AuthorRole.CUSTOMER,
                    visibility=SupportMessage.Visibility.PUBLIC,
                    body=payload["message"],
                )
                record_created_event(case, request.identity, initial_msg)
        except IntegrityError:
            concurrent = (
                _customer_case_qs(request.identity)
                .filter(submission_key=payload["submission_key"])
                .first()
            )
            if concurrent is None:
                return error("retry", 409)
            if concurrent.request_fingerprint != payload["request_fingerprint"]:
                return error("conflict", 409)
            return JsonResponse({**serialize_case(concurrent), "replayed": True}, status=200)

        case = _customer_case_qs(request.identity).get(pk=case.pk)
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


@endpoint(method="POST", access="customer")
def case_reply(request):
    payload = validate_case_message_payload(request.data, action="customer_reply")
    if payload is None:
        return error("invalid_payload", 400)
    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)
        result = run_customer_reply(
            customer=request.identity,
            reference=payload["reference"],
            body=payload["body"],
            submission_key=payload["submission_key"],
        )
        if result.error_code is not None or result.case is None:
            return error(result.error_code or "invalid_payload", result.status_code)
        case = _customer_case_qs(request.identity).get(pk=result.case.pk)
        body = {**serialize_case(case), "replayed": result.replayed}
    return JsonResponse(body, status=result.status_code)


@endpoint(method="POST", access="customer")
def case_reopen(request):
    payload = validate_case_message_payload(request.data, action="customer_reopen")
    if payload is None:
        return error("invalid_payload", 400)
    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)
        result = run_customer_reopen(
            customer=request.identity,
            reference=payload["reference"],
            body=payload["body"],
            submission_key=payload["submission_key"],
        )
        if result.error_code is not None or result.case is None:
            return error(result.error_code or "invalid_payload", result.status_code)
        case = _customer_case_qs(request.identity).get(pk=result.case.pk)
        body = {**serialize_case(case), "replayed": result.replayed}
    return JsonResponse(body, status=result.status_code)


@endpoint(method="GET", access="platform")
def staff_cases_list(request):
    denial = console_denial(request, "support")
    if denial is not None:
        return denial

    ok_ref, raw_ref = _parse_single_query(request, "reference")
    ok_status, raw_status = _parse_single_query(request, "status")
    ok_assign, raw_assign = _parse_single_query(request, "assignment")
    ok_esc, raw_esc = _parse_single_query(request, "escalated")
    if not (ok_ref and ok_status and ok_assign and ok_esc):
        return error("invalid_query", 400)

    if raw_ref is not None:
        ref = parse_case_reference(raw_ref)
        if ref is None:
            return error("case_not_found", 404)
        case = _staff_case_qs().filter(reference=ref).first()
        if case is None:
            return error("case_not_found", 404)
        return JsonResponse(serialize_case(case, include_internal=True))

    qs = _staff_case_qs().order_by("-updated_at", "-id")
    if raw_status:
        if raw_status not in SupportCase.Status.values:
            return error("invalid_query", 400)
        qs = qs.filter(status=raw_status)
    if raw_assign == "mine":
        qs = qs.filter(assigned_to=request.identity)
    elif raw_assign == "unassigned":
        qs = qs.filter(assigned_to__isnull=True)
    elif raw_assign not in (None, "", "all"):
        return error("invalid_query", 400)
    if raw_esc == "1":
        qs = qs.exclude(escalated_to="")

    return JsonResponse(
        {"cases": [serialize_case(case, include_internal=True) for case in qs[:100]]}
    )


@endpoint(method="POST", access="platform")
def staff_case_action(request):
    if not set(request.data).issubset(_ALLOWED_STAFF_ACTION_KEYS):
        return error("invalid_payload", 400)
    raw_ref = request.data.get("reference")
    action = request.data.get("action")
    expected_revision = _parse_revision(request.data.get("revision"))
    with transaction.atomic():
        denial = console_denial(request, "support")
        if denial is not None:
            return denial
        result = run_staff_action(
            actor=request.identity,
            case_ref=raw_ref if isinstance(raw_ref, str) else "",
            action=action if isinstance(action, str) else "",
            data=request.data,
            expected_revision=expected_revision,
        )
        if result.error_code is not None or result.case is None:
            return error(result.error_code or "invalid_payload", result.status_code)
        if not result.replayed:
            audit.record(
                request,
                f"support_case_{action}",
                target_user_id=result.case.customer_id,
                before=result.audit_before,
                after=result.audit_after,
                reason=result.audit_reason,
                status=result.status_code,
            )
        case = _staff_case_qs().get(pk=result.case.pk)
        body = {**serialize_case(case, include_internal=True), "replayed": result.replayed}
    return JsonResponse(body, status=result.status_code)
