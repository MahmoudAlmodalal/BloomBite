"""Reversible, screen-group-gated GET redirects for migrating legacy Django consoles."""

import os
from collections.abc import Iterable
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from django.conf import settings
from django.http import HttpResponse, HttpResponseRedirect

ROLLOUT_GROUPS: frozenset[str] = frozenset(
    {
        "overview",
        "onboarding",
        "platform_admin",
        "workspace",
        "orders",
        "delivery",
        "payments_ops",
        "support",
        "reports",
        "promotions",
        "finance_core",
        "finance_reconcile",
        "finance_settlement",
        "finance_reports",
        "payment_simulator",
    }
)

# Defense-in-depth: never forward PII, credentials, CSRF tokens, or nested redirects.
SENSITIVE_QUERY_PARAMS: frozenset[str] = frozenset(
    {
        "email",
        "phone",
        "token",
        "csrfmiddlewaretoken",
        "password",
        "secret",
        "otp",
        "totp",
        "code",
        "authorization",
        "cookie",
        "session",
        "bb_session",
        "grant_id",
        "next",
        "redirect",
        "return_to",
    }
)

_SETTING_NAME = "DASHBOARD_ROLLOUT_GROUPS"


def _has_control_chars(value: str) -> bool:
    return any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in value)


def _normalize_tokens(raw: object) -> set[str]:
    if raw is None:
        return set()
    if isinstance(raw, str):
        items: Iterable[object] = raw.split(",")
    elif isinstance(raw, Iterable):
        items = raw
    else:
        return set()
    return {item.strip().lower() for item in items if isinstance(item, str) and item.strip()}


def active_rollout_groups() -> frozenset[str]:
    """Return the active screen groups from Django settings or env var (default: empty)."""
    raw = getattr(settings, _SETTING_NAME, None)
    if raw is None:
        raw = os.environ.get(_SETTING_NAME, "")
    tokens = _normalize_tokens(raw)
    if "*" in tokens or "all" in tokens:
        return ROLLOUT_GROUPS
    return ROLLOUT_GROUPS & tokens


def is_rollout_enabled(group: str) -> bool:
    """Return True only when ``group`` is a known screen group and currently enabled."""
    return isinstance(group, str) and group in active_rollout_groups()


def _parse_accept_media_types(header: str) -> set[str]:
    accepted: set[str] = set()
    for part in header.split(","):
        sections = [section.strip() for section in part.split(";")]
        media_type = sections[0].lower()
        if not media_type:
            continue
        quality = 1.0
        for param in sections[1:]:
            key, sep, val = param.partition("=")
            if sep and key.strip().lower() == "q":
                try:
                    quality = float(val.strip())
                except ValueError:
                    quality = 0.0
                break
        if quality > 0:
            accepted.add(media_type)
    return accepted


def wants_json_or_csv(request) -> bool:
    """Return True when the caller explicitly requests JSON or CSV instead of HTML."""
    get_params = getattr(request, "GET", {})
    if hasattr(get_params, "getlist"):
        formats = get_params.getlist("format")
    else:
        raw_format = get_params.get("format", "")
        formats = [raw_format] if isinstance(raw_format, str) else []
    if any(isinstance(fmt, str) and fmt.strip().lower() in ("json", "csv") for fmt in formats):
        return True

    headers = getattr(request, "headers", {})
    accept = headers.get("Accept", "") if hasattr(headers, "get") else ""
    if not isinstance(accept, str) or not accept:
        return False
    media_types = _parse_accept_media_types(accept)
    if "text/html" in media_types:
        return False
    return "application/json" in media_types or "text/csv" in media_types


def is_safe_relative_path(target_path: str) -> bool:
    """Accept only single-slash relative paths without backslashes, control chars, or '..'."""
    if not isinstance(target_path, str) or not target_path:
        return False
    if not target_path.startswith("/") or target_path.startswith("//"):
        return False
    if "\\" in target_path or _has_control_chars(target_path):
        return False
    parts = urlsplit(target_path)
    if parts.scheme or parts.netloc:
        return False
    return ".." not in parts.path.split("/")


def _ordered_allowlist(allowed_params: Iterable[str]) -> list[str]:
    ordered_source: Iterable[str] = (
        allowed_params if isinstance(allowed_params, (list, tuple)) else sorted(set(allowed_params))
    )
    seen: set[str] = set()
    result: list[str] = []
    for key in ordered_source:
        if not isinstance(key, str) or not key or key in seen:
            continue
        if key.lower() in SENSITIVE_QUERY_PARAMS:
            continue
        seen.add(key)
        result.append(key)
    return result


def maybe_redirect_console(
    request,
    group: str,
    target_path: str,
    allowed_params: Iterable[str] = (),
) -> HttpResponse | None:
    """Return a private 302 redirect for safe GET/HEAD navigations when ``group`` is active."""
    if request.GET.get("legacy") == "1":
        return None
    if not is_rollout_enabled(group):
        return None
    if request.method not in ("GET", "HEAD"):
        return None
    if wants_json_or_csv(request):
        return None
    if not is_safe_relative_path(target_path):
        raise ValueError(f"Unsafe redirect target: {target_path!r}")

    parts = urlsplit(target_path)
    pairs = [
        (key, value)
        for key, value in parse_qsl(parts.query, keep_blank_values=False)
        if key.lower() not in SENSITIVE_QUERY_PARAMS and not _has_control_chars(value)
    ]
    get_params = getattr(request, "GET", {})
    for key in _ordered_allowlist(allowed_params):
        if hasattr(get_params, "getlist"):
            values = get_params.getlist(key)
        elif key in get_params:
            values = [get_params[key]]
        else:
            values = []
        for value in values:
            if isinstance(value, str) and value and not _has_control_chars(value):
                pairs.append((key, value))

    location = urlunsplit(("", "", parts.path, urlencode(pairs), parts.fragment))
    response = HttpResponseRedirect(location)
    response["Cache-Control"] = "private, no-store"
    response["Vary"] = "Accept, Cookie"
    response["X-Content-Type-Options"] = "nosniff"
    response["Referrer-Policy"] = "same-origin"
    return response
