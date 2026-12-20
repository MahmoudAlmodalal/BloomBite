"""Extension seam for #113 triage, SLA, escalation routing, and remedy workflows."""

import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from django.db import transaction

logger = logging.getLogger("support")


@dataclass(frozen=True)
class CaseActionContext:
    case: Any
    event: Any
    actor: Any
    action: str
    metadata: dict[str, Any] = field(default_factory=dict)


CaseHook = Callable[[CaseActionContext], None]
ResolutionValidator = Callable[[Any, Any, str], None]

_CASE_HOOKS: dict[str, list[CaseHook]] = {}
_RESOLUTION_VALIDATORS: dict[str, list[ResolutionValidator]] = {}


def register_case_hook(event_type: str, handler: CaseHook) -> Callable[[], None]:
    """Subscribe a handler to a SupportCaseEvent.event_type (or '*' for all events)."""
    bucket = _CASE_HOOKS.setdefault(event_type, [])
    bucket.append(handler)

    def unregister() -> None:
        if handler in bucket:
            bucket.remove(handler)

    return unregister


def emit_case_event(
    case: Any,
    event: Any,
    *,
    actor: Any,
    action: str,
    metadata: dict[str, Any] | None = None,
) -> None:
    """Invoke registered #113 hooks safely inside savepoints."""
    handlers = [*_CASE_HOOKS.get(event.event_type, ()), *_CASE_HOOKS.get("*", ())]
    if not handlers:
        return
    context = CaseActionContext(
        case=case,
        event=event,
        actor=actor,
        action=action,
        metadata=dict(metadata or {}),
    )
    for handler in handlers:
        try:
            with transaction.atomic():
                handler(context)
        except Exception:
            logger.exception(
                "Support case hook failed for event_type=%s action=%s",
                event.event_type,
                action,
            )


def register_resolution_validator(
    outcome: str, validator: ResolutionValidator
) -> Callable[[], None]:
    """Register a synchronous validator run before resolving a case with a given outcome."""
    bucket = _RESOLUTION_VALIDATORS.setdefault(outcome, [])
    bucket.append(validator)

    def unregister() -> None:
        if validator in bucket:
            bucket.remove(validator)

    return unregister


def validate_resolution(case: Any, actor: Any, outcome: str, summary: str) -> None:
    """Run #113 validators for the chosen resolution outcome (may raise ValueError)."""
    for validator in _RESOLUTION_VALIDATORS.get(outcome, ()):
        validator(case, actor, summary)
