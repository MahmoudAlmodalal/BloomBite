"""Transactional support-case workflow shared by customer API, staff API, and staff console."""

from dataclasses import dataclass

from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.accounts.models import User

from .hooks import emit_case_event, validate_resolution
from .models import SupportCase, SupportCaseEvent, SupportMessage
from .notifications import enqueue_case_event
from .services import (
    ACTIVE_CUSTOMER_REPLY_STATUSES,
    MAX_MESSAGE_LENGTH,
    MAX_REASON_LENGTH,
    MAX_SUMMARY_LENGTH,
    parse_case_reference,
    payload_fingerprint,
    validate_submission_key,
)

VALID_ESCALATION_TARGETS = {
    value for value in SupportCase.EscalationTarget.values if value
}
VALID_RESOLUTION_OUTCOMES = {
    value for value in SupportCase.ResolutionOutcome.values if value
}
VALID_WAIT_STATUSES = {
    SupportCase.Status.WAITING_CUSTOMER,
    SupportCase.Status.WAITING_SUPPORT,
}
VALID_REPLY_NEXT_STATUSES = {
    "keep",
    SupportCase.Status.WAITING_CUSTOMER,
    SupportCase.Status.INVESTIGATING,
    SupportCase.Status.WAITING_SUPPORT,
}


@dataclass(frozen=True)
class WorkflowResult:
    case: SupportCase | None
    status_code: int
    error_code: str | None = None
    replayed: bool = False
    event: SupportCaseEvent | None = None
    audit_before: dict | None = None
    audit_after: dict | None = None
    audit_reason: str = ""


def eligible_support_agents():
    """Return active verified users with an active platform support grant."""
    return (
        User.objects.filter(
            is_active=True,
            is_verified=True,
            closed_at=None,
            grants__role="platform",
            grants__support=True,
            grants__active=True,
        )
        .distinct()
        .order_by("email", "id")
    )


def _parse_int_id(raw):
    if isinstance(raw, bool):
        return None
    if isinstance(raw, int):
        return raw if 0 < raw < 2**31 else None
    if isinstance(raw, str) and raw.isascii() and raw.isdigit() and len(raw) <= 10:
        value = int(raw)
        return value if 0 < value < 2**31 else None
    return None


def _check_replay(case: SupportCase, submission_key: str, fingerprint: str) -> WorkflowResult | None:
    if not submission_key:
        return None
    existing = SupportCaseEvent.objects.filter(case=case, submission_key=submission_key).first()
    if existing is None:
        return None
    if existing.request_fingerprint != fingerprint:
        return WorkflowResult(None, 409, "conflict")
    return WorkflowResult(case, 200, replayed=True, event=existing)


def _clean_text(raw, max_len: int, *, required: bool = True) -> str | None:
    if raw is None and not required:
        return ""
    if not isinstance(raw, str):
        return None
    cleaned = raw.strip()
    if required and not cleaned:
        return None
    if len(cleaned) > max_len:
        return None
    return cleaned


def _audit_snapshot(case: SupportCase) -> dict:
    return {
        "state": case.status,
        "reference": case.reference,
        "order_id": str(case.order_id),
    }


def _bump_and_save(case: SupportCase, fields: list[str]) -> None:
    case.revision += 1
    case.save(update_fields=[*fields, "revision", "updated_at"])


def record_created_event(case: SupportCase, customer: User, message: SupportMessage) -> SupportCaseEvent:
    event = SupportCaseEvent.objects.create(
        case=case,
        actor=customer,
        actor_role=SupportMessage.AuthorRole.CUSTOMER,
        event_type=SupportCaseEvent.EventType.CREATED,
        visibility=SupportCaseEvent.Visibility.PUBLIC,
        to_status=case.status,
        message=message,
        metadata={"topic": case.topic},
    )
    emit_case_event(case, event, actor=customer, action="create")
    return event


def run_customer_reply(*, customer: User, reference: str, body: str, submission_key: str) -> WorkflowResult:
    parsed_ref = parse_case_reference(reference)
    clean_key = validate_submission_key(submission_key)
    clean_body = _clean_text(body, MAX_MESSAGE_LENGTH, required=True)
    if parsed_ref is None or clean_key is None or clean_body is None:
        return WorkflowResult(None, 400, "invalid_payload")

    fingerprint = payload_fingerprint(
        {"action": "customer_reply", "body": clean_body, "reference": parsed_ref}
    )
    case = (
        SupportCase.objects.select_for_update()
        .filter(reference=parsed_ref, customer=customer)
        .first()
    )
    if case is None:
        return WorkflowResult(None, 404, "case_not_found")

    replay = _check_replay(case, clean_key, fingerprint)
    if replay is not None:
        return replay

    if case.status == SupportCase.Status.CLOSED:
        return WorkflowResult(None, 409, "case_closed")
    if case.status == SupportCase.Status.RESOLVED:
        return WorkflowResult(None, 409, "case_resolved")
    if case.status not in ACTIVE_CUSTOMER_REPLY_STATUSES:
        return WorkflowResult(None, 409, "invalid_transition")

    now = timezone.now()
    from_status = case.status
    to_status = (
        SupportCase.Status.WAITING_SUPPORT
        if from_status == SupportCase.Status.WAITING_CUSTOMER
        else from_status
    )

    try:
        with transaction.atomic():
            msg = SupportMessage.objects.create(
                case=case,
                author=customer,
                author_role=SupportMessage.AuthorRole.CUSTOMER,
                visibility=SupportMessage.Visibility.PUBLIC,
                body=clean_body,
                submission_key=clean_key,
                request_fingerprint=fingerprint,
            )
            case.last_customer_reply_at = now
            case.status = to_status
            _bump_and_save(case, ["last_customer_reply_at", "status"])
            event = SupportCaseEvent.objects.create(
                case=case,
                actor=customer,
                actor_role=SupportMessage.AuthorRole.CUSTOMER,
                event_type=SupportCaseEvent.EventType.CUSTOMER_REPLY,
                visibility=SupportCaseEvent.Visibility.PUBLIC,
                from_status=from_status,
                to_status=to_status,
                message=msg,
                submission_key=clean_key,
                request_fingerprint=fingerprint,
            )
    except IntegrityError:
        replay = _check_replay(case, clean_key, fingerprint)
        return replay or WorkflowResult(None, 409, "retry")

    emit_case_event(case, event, actor=customer, action="customer_reply")
    return WorkflowResult(case, 201, event=event)


def run_customer_reopen(*, customer: User, reference: str, body: str, submission_key: str) -> WorkflowResult:
    parsed_ref = parse_case_reference(reference)
    clean_key = validate_submission_key(submission_key)
    clean_body = _clean_text(body, MAX_MESSAGE_LENGTH, required=True)
    if parsed_ref is None or clean_key is None or clean_body is None:
        return WorkflowResult(None, 400, "invalid_payload")

    fingerprint = payload_fingerprint(
        {"action": "customer_reopen", "body": clean_body, "reference": parsed_ref}
    )
    case = (
        SupportCase.objects.select_for_update()
        .filter(reference=parsed_ref, customer=customer)
        .first()
    )
    if case is None:
        return WorkflowResult(None, 404, "case_not_found")

    replay = _check_replay(case, clean_key, fingerprint)
    if replay is not None:
        return replay

    if case.status == SupportCase.Status.CLOSED:
        return WorkflowResult(None, 409, "case_closed")
    if case.status != SupportCase.Status.RESOLVED:
        return WorkflowResult(None, 409, "invalid_transition")

    now = timezone.now()
    previous_outcome = case.resolution_outcome
    try:
        with transaction.atomic():
            msg = SupportMessage.objects.create(
                case=case,
                author=customer,
                author_role=SupportMessage.AuthorRole.CUSTOMER,
                visibility=SupportMessage.Visibility.PUBLIC,
                body=clean_body,
                submission_key=clean_key,
                request_fingerprint=fingerprint,
            )
            case.status = SupportCase.Status.WAITING_SUPPORT
            case.resolved_at = None
            case.resolved_by = None
            case.resolution_outcome = SupportCase.ResolutionOutcome.NONE
            case.resolution_summary = ""
            case.reopened_at = now
            case.reopen_count += 1
            case.last_customer_reply_at = now
            _bump_and_save(
                case,
                [
                    "status",
                    "resolved_at",
                    "resolved_by",
                    "resolution_outcome",
                    "resolution_summary",
                    "reopened_at",
                    "reopen_count",
                    "last_customer_reply_at",
                ],
            )
            event = SupportCaseEvent.objects.create(
                case=case,
                actor=customer,
                actor_role=SupportMessage.AuthorRole.CUSTOMER,
                event_type=SupportCaseEvent.EventType.REOPENED,
                visibility=SupportCaseEvent.Visibility.PUBLIC,
                from_status=SupportCase.Status.RESOLVED,
                to_status=SupportCase.Status.WAITING_SUPPORT,
                resolution_outcome=previous_outcome,
                message=msg,
                submission_key=clean_key,
                request_fingerprint=fingerprint,
                metadata={"reopen_count": case.reopen_count},
            )
    except IntegrityError:
        replay = _check_replay(case, clean_key, fingerprint)
        return replay or WorkflowResult(None, 409, "retry")

    enqueue_case_event(case, event)
    emit_case_event(case, event, actor=customer, action="reopen")
    return WorkflowResult(case, 200, event=event)


def run_staff_action(
    *,
    actor: User,
    case_ref: str,
    action: str,
    data: dict,
    expected_revision: int | None,
) -> WorkflowResult:
    parsed_ref = parse_case_reference(case_ref)
    clean_key = validate_submission_key(data.get("submission_key"))
    if parsed_ref is None or clean_key is None or not isinstance(action, str):
        return WorkflowResult(None, 400, "invalid_payload")

    case = SupportCase.objects.select_for_update().filter(reference=parsed_ref).first()
    if case is None:
        return WorkflowResult(None, 404, "case_not_found")

    canonical = _canonical_staff_payload(action, parsed_ref, data)
    if canonical is None:
        return WorkflowResult(None, 400, "invalid_payload")
    fingerprint = payload_fingerprint(canonical)

    replay = _check_replay(case, clean_key, fingerprint)
    if replay is not None:
        return replay

    if expected_revision is None or case.revision != expected_revision:
        return WorkflowResult(None, 409, "conflict")

    audit_before = _audit_snapshot(case)
    now = timezone.now()

    if action == "assign":
        result = _do_assign(case, actor, data, clean_key, fingerprint, now, reassign=False)
    elif action == "reassign":
        result = _do_assign(case, actor, data, clean_key, fingerprint, now, reassign=True)
    elif action == "investigate":
        result = _do_investigate(case, actor, clean_key, fingerprint, now)
    elif action == "status":
        result = _do_status(case, actor, data, clean_key, fingerprint)
    elif action == "escalate":
        result = _do_escalate(case, actor, data, clean_key, fingerprint, now)
    elif action == "reply":
        result = _do_staff_reply(case, actor, data, clean_key, fingerprint, now)
    elif action == "note":
        result = _do_internal_note(case, actor, data, clean_key, fingerprint)
    elif action == "resolve":
        result = _do_resolve(case, actor, data, clean_key, fingerprint, now)
    else:
        return WorkflowResult(None, 400, "invalid_action")

    if result.error_code is not None or result.event is None:
        return result

    enqueue_case_event(case, result.event)
    emit_case_event(case, result.event, actor=actor, action=action)
    return WorkflowResult(
        case=case,
        status_code=result.status_code,
        event=result.event,
        audit_before=audit_before,
        audit_after=_audit_snapshot(case),
        audit_reason=result.audit_reason,
    )


def _canonical_staff_payload(action: str, ref: str, data: dict) -> dict | None:
    if action in ("assign", "reassign"):
        assignee_raw = data.get("assignee_id")
        reason = _clean_text(data.get("reason", ""), MAX_REASON_LENGTH, required=False)
        if reason is None:
            return None
        return {
            "action": action,
            "assignee_id": str(assignee_raw) if assignee_raw not in (None, "") else "",
            "reason": reason,
            "reference": ref,
        }
    if action == "investigate":
        return {"action": action, "reference": ref}
    if action == "status":
        target = data.get("status")
        if target not in VALID_WAIT_STATUSES:
            return None
        return {"action": action, "reference": ref, "status": target}
    if action == "escalate":
        target = data.get("escalated_to")
        reason = _clean_text(data.get("reason"), MAX_REASON_LENGTH, required=True)
        if target not in VALID_ESCALATION_TARGETS or reason is None:
            return None
        return {"action": action, "escalated_to": target, "reason": reason, "reference": ref}
    if action == "reply":
        body = _clean_text(data.get("body"), MAX_MESSAGE_LENGTH, required=True)
        next_status = data.get("next_status") or ""
        if body is None or (next_status and next_status not in VALID_REPLY_NEXT_STATUSES):
            return None
        return {"action": action, "body": body, "next_status": next_status, "reference": ref}
    if action == "note":
        body = _clean_text(data.get("body"), MAX_MESSAGE_LENGTH, required=True)
        if body is None:
            return None
        return {"action": action, "body": body, "reference": ref}
    if action == "resolve":
        outcome = data.get("outcome")
        summary = _clean_text(data.get("summary"), MAX_SUMMARY_LENGTH, required=True)
        if outcome not in VALID_RESOLUTION_OUTCOMES or summary is None:
            return None
        return {"action": action, "outcome": outcome, "reference": ref, "summary": summary}
    return None


def _do_assign(case, actor, data, key, fingerprint, now, *, reassign: bool) -> WorkflowResult:
    if case.status == SupportCase.Status.CLOSED:
        return WorkflowResult(None, 409, "case_closed")
    raw_assignee = data.get("assignee_id")
    if raw_assignee in (None, ""):
        if reassign:
            return WorkflowResult(None, 400, "invalid_assignee")
        assignee = actor
    else:
        assignee_id = _parse_int_id(raw_assignee)
        if assignee_id is None:
            return WorkflowResult(None, 400, "invalid_assignee")
        assignee = eligible_support_agents().filter(pk=assignee_id).first()
        if assignee is None:
            return WorkflowResult(None, 400, "invalid_assignee")

    if not reassign and case.assigned_to_id is not None:
        return WorkflowResult(None, 409, "already_assigned")
    if reassign and case.assigned_to_id == assignee.pk:
        return WorkflowResult(None, 409, "unchanged")

    previous_id = case.assigned_to_id
    reason = _clean_text(data.get("reason", ""), MAX_REASON_LENGTH, required=False) or ""
    event_type = (
        SupportCaseEvent.EventType.REASSIGNED
        if previous_id is not None
        else SupportCaseEvent.EventType.ASSIGNED
    )
    case.assigned_to = assignee
    case.assigned_at = now
    _bump_and_save(case, ["assigned_to", "assigned_at"])
    event = SupportCaseEvent.objects.create(
        case=case,
        actor=actor,
        actor_role=SupportMessage.AuthorRole.SUPPORT,
        event_type=event_type,
        visibility=SupportCaseEvent.Visibility.INTERNAL,
        from_status=case.status,
        to_status=case.status,
        assignee=assignee,
        previous_assignee_id=previous_id,
        submission_key=key,
        request_fingerprint=fingerprint,
        internal_note=reason,
    )
    return WorkflowResult(case, 200, event=event, audit_reason=f"assignee_id={assignee.pk}")


def _do_investigate(case, actor, key, fingerprint, now) -> WorkflowResult:
    if case.status in (
        SupportCase.Status.INVESTIGATING,
        SupportCase.Status.RESOLVED,
        SupportCase.Status.CLOSED,
    ):
        return WorkflowResult(None, 409, "invalid_transition")
    from_status = case.status
    fields = ["status"]
    auto_assigned = False
    if case.assigned_to_id is None:
        case.assigned_to = actor
        case.assigned_at = now
        fields.extend(["assigned_to", "assigned_at"])
        auto_assigned = True
    case.status = SupportCase.Status.INVESTIGATING
    _bump_and_save(case, fields)
    if auto_assigned:
        SupportCaseEvent.objects.create(
            case=case,
            actor=actor,
            actor_role=SupportMessage.AuthorRole.SUPPORT,
            event_type=SupportCaseEvent.EventType.ASSIGNED,
            visibility=SupportCaseEvent.Visibility.INTERNAL,
            from_status=from_status,
            to_status=from_status,
            assignee=actor,
        )
    event = SupportCaseEvent.objects.create(
        case=case,
        actor=actor,
        actor_role=SupportMessage.AuthorRole.SUPPORT,
        event_type=SupportCaseEvent.EventType.INVESTIGATING,
        visibility=SupportCaseEvent.Visibility.PUBLIC,
        from_status=from_status,
        to_status=SupportCase.Status.INVESTIGATING,
        submission_key=key,
        request_fingerprint=fingerprint,
    )
    return WorkflowResult(case, 200, event=event)


def _do_status(case, actor, data, key, fingerprint) -> WorkflowResult:
    if case.status in (SupportCase.Status.RESOLVED, SupportCase.Status.CLOSED):
        return WorkflowResult(None, 409, "invalid_transition")
    target = data["status"]
    if case.status == target:
        return WorkflowResult(None, 409, "invalid_transition")
    from_status = case.status
    case.status = target
    _bump_and_save(case, ["status"])
    event = SupportCaseEvent.objects.create(
        case=case,
        actor=actor,
        actor_role=SupportMessage.AuthorRole.SUPPORT,
        event_type=SupportCaseEvent.EventType.STATUS_CHANGED,
        visibility=SupportCaseEvent.Visibility.PUBLIC,
        from_status=from_status,
        to_status=target,
        submission_key=key,
        request_fingerprint=fingerprint,
    )
    return WorkflowResult(case, 200, event=event)


def _do_escalate(case, actor, data, key, fingerprint, now) -> WorkflowResult:
    if case.status in (SupportCase.Status.RESOLVED, SupportCase.Status.CLOSED):
        return WorkflowResult(None, 409, "invalid_transition")
    target = data["escalated_to"]
    reason = _clean_text(data["reason"], MAX_REASON_LENGTH, required=True)
    from_status = case.status
    case.status = SupportCase.Status.ESCALATED
    case.escalated_to = target
    case.escalated_at = now
    case.escalation_reason = reason
    _bump_and_save(case, ["status", "escalated_to", "escalated_at", "escalation_reason"])
    event = SupportCaseEvent.objects.create(
        case=case,
        actor=actor,
        actor_role=SupportMessage.AuthorRole.SUPPORT,
        event_type=SupportCaseEvent.EventType.ESCALATED,
        visibility=SupportCaseEvent.Visibility.PUBLIC,
        from_status=from_status,
        to_status=SupportCase.Status.ESCALATED,
        escalated_to=target,
        submission_key=key,
        request_fingerprint=fingerprint,
        # Internal escalation rationale stays strictly off customer responses and notifications.
        internal_note=reason,
    )
    return WorkflowResult(case, 200, event=event, audit_reason=f"escalated_to={target}")


def _do_staff_reply(case, actor, data, key, fingerprint, now) -> WorkflowResult:
    if case.status in (SupportCase.Status.RESOLVED, SupportCase.Status.CLOSED):
        return WorkflowResult(None, 409, "invalid_transition")
    body = _clean_text(data["body"], MAX_MESSAGE_LENGTH, required=True)
    next_status_choice = data.get("next_status") or ""
    from_status = case.status
    if next_status_choice == "keep":
        to_status = from_status
    elif next_status_choice:
        to_status = next_status_choice
    elif from_status == SupportCase.Status.ESCALATED:
        to_status = from_status
    else:
        to_status = SupportCase.Status.WAITING_CUSTOMER

    msg = SupportMessage.objects.create(
        case=case,
        author=actor,
        author_role=SupportMessage.AuthorRole.SUPPORT,
        visibility=SupportMessage.Visibility.PUBLIC,
        body=body,
        submission_key=key,
        request_fingerprint=fingerprint,
    )
    case.last_support_reply_at = now
    case.status = to_status
    _bump_and_save(case, ["last_support_reply_at", "status"])
    event = SupportCaseEvent.objects.create(
        case=case,
        actor=actor,
        actor_role=SupportMessage.AuthorRole.SUPPORT,
        event_type=SupportCaseEvent.EventType.PUBLIC_REPLY,
        visibility=SupportCaseEvent.Visibility.PUBLIC,
        from_status=from_status,
        to_status=to_status,
        message=msg,
        submission_key=key,
        request_fingerprint=fingerprint,
    )
    return WorkflowResult(case, 201, event=event)


def _do_internal_note(case, actor, data, key, fingerprint) -> WorkflowResult:
    body = _clean_text(data["body"], MAX_MESSAGE_LENGTH, required=True)
    msg = SupportMessage.objects.create(
        case=case,
        author=actor,
        author_role=SupportMessage.AuthorRole.SUPPORT,
        visibility=SupportMessage.Visibility.INTERNAL,
        body=body,
        submission_key=key,
        request_fingerprint=fingerprint,
    )
    _bump_and_save(case, [])
    event = SupportCaseEvent.objects.create(
        case=case,
        actor=actor,
        actor_role=SupportMessage.AuthorRole.SUPPORT,
        event_type=SupportCaseEvent.EventType.INTERNAL_NOTE,
        visibility=SupportCaseEvent.Visibility.INTERNAL,
        from_status=case.status,
        to_status=case.status,
        message=msg,
        submission_key=key,
        request_fingerprint=fingerprint,
    )
    # Deliberately omit note text from audit_reason and never notify the customer.
    return WorkflowResult(case, 201, event=event, audit_reason="internal_note_added")


def _do_resolve(case, actor, data, key, fingerprint, now) -> WorkflowResult:
    if case.status in (SupportCase.Status.RESOLVED, SupportCase.Status.CLOSED):
        return WorkflowResult(None, 409, "invalid_transition")
    outcome = data["outcome"]
    summary = _clean_text(data["summary"], MAX_SUMMARY_LENGTH, required=True)
    try:
        validate_resolution(case, actor, outcome, summary)
    except ValueError as exc:
        return WorkflowResult(None, 400, str(exc) or "invalid_resolution")

    from_status = case.status
    case.status = SupportCase.Status.RESOLVED
    case.resolution_outcome = outcome
    case.resolution_summary = summary
    case.resolved_by = actor
    case.resolved_at = now
    _bump_and_save(
        case,
        ["status", "resolution_outcome", "resolution_summary", "resolved_by", "resolved_at"],
    )
    event = SupportCaseEvent.objects.create(
        case=case,
        actor=actor,
        actor_role=SupportMessage.AuthorRole.SUPPORT,
        event_type=SupportCaseEvent.EventType.RESOLVED,
        visibility=SupportCaseEvent.Visibility.PUBLIC,
        from_status=from_status,
        to_status=SupportCase.Status.RESOLVED,
        resolution_outcome=outcome,
        submission_key=key,
        request_fingerprint=fingerprint,
        metadata={"resolution_summary": summary},
    )
    return WorkflowResult(case, 200, event=event, audit_reason=f"outcome={outcome}")
