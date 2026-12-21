#!/usr/bin/env python3
"""Fail CI when Django product HTML templates or HTML responses are added or expanded.

Scans ``backend/apps/`` (excluding ``tests``, ``migrations``, and ``__pycache__``) against
``backend/scripts/legacy_html_allowlist.json``. Template files use strict ``max_lines``
ceilings; Python files use exact per-rule HTML call-site counts so non-HTML edits (JSON
endpoints, rollout redirects) do not break the guard.

Django framework administration (``django.contrib.admin``) lives outside ``backend/apps/``
and is not restricted by this guard.
"""

from __future__ import annotations

import argparse
import ast
import json
import os
import re
import sys
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

EXCLUDED_PARTS = frozenset({"tests", "migrations", "__pycache__"})
HTML_EXTENSIONS = frozenset({".html", ".htm"})
KNOWN_RULES = frozenset(
    {
        "format_html",
        "html_content_type",
        "http_response_implicit_html",
        "inline_html_literal",
        "mark_safe",
        "render",
        "render_console",
        "render_to_string",
        "template_response",
    }
)

HTML_MEDIA_TYPES = frozenset(
    {
        "application/xhtml+xml",
        "image/svg+xml",
        "text/html",
    }
)
SAFE_CONTENT_TYPES = frozenset(
    {
        "application/json",
        "application/octet-stream",
        "application/pdf",
        "application/zip",
        "image/avif",
        "image/gif",
        "image/jpeg",
        "image/png",
        "image/webp",
        "text/calendar",
        "text/csv",
        "text/plain",
    }
)

IMPORT_SYMBOL_RULES: dict[tuple[str, str], str] = {
    ("apps.accounts.console", "render_console"): "render_console",
    ("django.shortcuts", "render"): "render",
    ("django.template", "Engine"): "template_response",
    ("django.template", "Template"): "template_response",
    ("django.template.loader", "get_template"): "template_response",
    ("django.template.loader", "render_to_string"): "render_to_string",
    ("django.template.loader", "select_template"): "template_response",
    ("django.template.response", "SimpleTemplateResponse"): "template_response",
    ("django.template.response", "TemplateResponse"): "template_response",
    ("django.utils.html", "format_html"): "format_html",
    ("django.utils.html", "format_html_join"): "format_html",
    ("django.utils.safestring", "SafeString"): "mark_safe",
    ("django.utils.safestring", "SafeText"): "mark_safe",
    ("django.utils.safestring", "mark_safe"): "mark_safe",
}
HTTP_RESPONSE_IMPORTS: frozenset[tuple[str, str]] = frozenset(
    {
        ("django.http", "HttpResponse"),
        ("django.http", "StreamingHttpResponse"),
        ("django.http.response", "HttpResponse"),
        ("django.http.response", "StreamingHttpResponse"),
    }
)
MODULE_ATTR_RULES: dict[str, dict[str, str]] = {
    "apps.accounts.console": {"render_console": "render_console"},
    "django.shortcuts": {"render": "render"},
    "django.template": {"Engine": "template_response", "Template": "template_response"},
    "django.template.loader": {
        "get_template": "template_response",
        "render_to_string": "render_to_string",
        "select_template": "template_response",
    },
    "django.template.response": {
        "SimpleTemplateResponse": "template_response",
        "TemplateResponse": "template_response",
    },
    "django.utils.html": {
        "format_html": "format_html",
        "format_html_join": "format_html",
    },
    "django.utils.safestring": {
        "SafeString": "mark_safe",
        "SafeText": "mark_safe",
        "mark_safe": "mark_safe",
    },
}
HTTP_RESPONSE_MODULES = frozenset({"django.http", "django.http.response"})

BARE_SYMBOL_RULES: dict[str, str] = {
    "SafeString": "mark_safe",
    "SafeText": "mark_safe",
    "SimpleTemplateResponse": "template_response",
    "TemplateResponse": "template_response",
    "format_html": "format_html",
    "format_html_join": "format_html",
    "get_template": "template_response",
    "mark_safe": "mark_safe",
    "render": "render",
    "render_console": "render_console",
    "render_to_string": "render_to_string",
    "select_template": "template_response",
}
BARE_HTTP_RESPONSES = frozenset({"HttpResponse", "StreamingHttpResponse"})

INLINE_HTML_RE = re.compile(
    r"<!doctype\s+html\b"
    r"|<\s*(?:html|head|body|title|meta|style|script|div|span|form|input|button"
    r"|select|textarea|label|table|thead|tbody|tfoot|tr|th|td|h[1-6]|p|ul|ol|li"
    r"|section|main|header|footer|nav|article|aside|iframe|svg)\b(?:\s[^<>]*)?>"
    r"|<\s*a\b\s+[^<>]*\bhref\s*="
    r"|<\s*(?:br|hr)\s*/?>",
    re.IGNORECASE,
)

APP_MIGRATION_PATHS: dict[str, str] = {
    "accounts": "src/app/(dashboard)/admin/...",
    "delivery": "src/app/(dashboard)/admin/delivery/...",
    "finance": "src/app/(dashboard)/finance/...",
    "orders": "src/app/(dashboard)/orders/... (or src/app/(payment)/... for hosted payment flows)",
    "promotions": "src/app/(dashboard)/promotions/...",
    "reports": "src/app/(dashboard)/reports/...",
    "support": "src/app/(dashboard)/support/...",
}


@dataclass(frozen=True)
class Violation:
    path: str
    line: int
    rule: str
    message: str
    migration: str

    def format(self) -> str:
        return (
            f"{self.path}:{self.line} [{self.rule}] {self.message}\n"
            f"  -> Migrate: {self.migration}"
        )


def migration_hint(rel_path: str) -> str:
    if "hosted_simulator" in rel_path or "payment_simulator" in rel_path:
        target = "src/app/(payment)/..."
    else:
        parts = Path(rel_path).parts
        app = parts[2] if len(parts) > 2 and parts[:2] == ("backend", "apps") else ""
        target = APP_MIGRATION_PATHS.get(
            app, "src/app/(dashboard)/... (or src/app/(payment)/...)"
        )
    return (
        f"Build this screen in Next.js under {target}, add its JSON endpoint to "
        "docs/backend/openapi.yaml, and regenerate types with `npm run api:generate`."
    )


def shrink_hint(rel_path: str) -> str:
    return (
        "Shrink or remove this entry in backend/scripts/legacy_html_allowlist.json "
        f"for {rel_path} so legacy exceptions ratchet down strictly as screens retire."
    )


def _is_excluded(rel_to_apps: Path) -> bool:
    return any(part in EXCLUDED_PARTS for part in rel_to_apps.parts)


def _media_type(value: str) -> str:
    return value.split(";", 1)[0].strip().lower()


def _string_constant(node: ast.expr | None) -> str | None:
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    return None


def _is_empty_content(node: ast.expr) -> bool:
    return isinstance(node, ast.Constant) and node.value in ("", b"", None)


def _dotted_name(node: ast.expr) -> str | None:
    parts: list[str] = []
    cur: ast.expr = node
    while isinstance(cur, ast.Attribute):
        parts.append(cur.attr)
        cur = cur.value
    if isinstance(cur, ast.Name):
        parts.append(cur.id)
        return ".".join(reversed(parts))
    return None


def _resolve_relative_module(rel_path: str, level: int, module: str | None) -> str:
    path = Path(rel_path)
    # rel_path is "backend/apps/<app>/.../<file>.py"
    package_parts = list(path.parts[1:-1])
    if level > 1:
        trim = level - 1
        package_parts = package_parts[:-trim] if trim <= len(package_parts) else []
    if module:
        package_parts.extend(module.split("."))
    return ".".join(package_parts)


def _docstring_nodes(tree: ast.AST) -> set[int]:
    ids: set[int] = set()
    for node in ast.walk(tree):
        if (
            isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef))
            and node.body
            and isinstance(node.body[0], ast.Expr)
        ):
            val = node.body[0].value
            if isinstance(val, ast.Constant) and isinstance(val.value, str):
                ids.add(id(val))
    return ids


class _PythonHtmlScanner(ast.NodeVisitor):
    def __init__(self, rel_path: str, docstrings: set[int]) -> None:
        self.rel_path = rel_path
        self.docstrings = docstrings
        self.symbol_rules: dict[str, str] = {}
        self.http_response_aliases: set[str] = set()
        self.module_aliases: dict[str, str] = {}
        self.hits: dict[str, list[int]] = defaultdict(list)
        self._joined_str_constants: set[int] = set()

    def _record(self, rule: str, line: int) -> None:
        self.hits[rule].append(line)

    def _register_import_from(self, node: ast.ImportFrom) -> None:
        if node.level:
            module = _resolve_relative_module(self.rel_path, node.level, node.module)
        else:
            module = node.module or ""
        for alias in node.names:
            if alias.name == "*":
                continue
            local = alias.asname or alias.name
            key = (module, alias.name)
            if key in IMPORT_SYMBOL_RULES:
                self.symbol_rules[local] = IMPORT_SYMBOL_RULES[key]
            elif key in HTTP_RESPONSE_IMPORTS:
                self.http_response_aliases.add(local)
            else:
                full = f"{module}.{alias.name}" if module else alias.name
                if full in MODULE_ATTR_RULES or full in HTTP_RESPONSE_MODULES:
                    self.module_aliases[local] = full

    def visit_Import(self, node: ast.Import) -> None:
        for alias in node.names:
            if alias.asname:
                self.module_aliases[alias.asname] = alias.name
            else:
                top = alias.name.split(".", 1)[0]
                self.module_aliases[top] = top
        self.generic_visit(node)

    def visit_ImportFrom(self, node: ast.ImportFrom) -> None:
        self._register_import_from(node)
        self.generic_visit(node)

    def _call_rule_and_is_http(self, func: ast.expr) -> tuple[str | None, bool]:
        if isinstance(func, ast.Name):
            if func.id in self.symbol_rules:
                return self.symbol_rules[func.id], False
            if func.id in self.http_response_aliases:
                return None, True
            if func.id in BARE_SYMBOL_RULES:
                return BARE_SYMBOL_RULES[func.id], False
            if func.id in BARE_HTTP_RESPONSES:
                return None, True
            return None, False

        dotted = _dotted_name(func)
        if not dotted:
            return None, False
        head, tail = dotted.rsplit(".", 1)
        resolved_head = self._resolve_module_prefix(head)
        for candidate_mod in (head, resolved_head):
            if candidate_mod in MODULE_ATTR_RULES and tail in MODULE_ATTR_RULES[candidate_mod]:
                return MODULE_ATTR_RULES[candidate_mod][tail], False
            if candidate_mod in HTTP_RESPONSE_MODULES and tail in BARE_HTTP_RESPONSES:
                return None, True
        return None, False

    def _resolve_module_prefix(self, dotted: str) -> str:
        parts = dotted.split(".")
        for size in range(len(parts), 0, -1):
            prefix = ".".join(parts[:size])
            if prefix in self.module_aliases:
                remainder = parts[size:]
                mapped = self.module_aliases[prefix]
                return ".".join([mapped, *remainder]) if remainder else mapped
        return dotted

    def _check_http_response(self, node: ast.Call) -> None:
        content_type_expr: ast.expr | None = None
        if len(node.args) >= 2:
            content_type_expr = node.args[1]
        for kw in node.keywords:
            if kw.arg in ("content_type", "mimetype"):
                content_type_expr = kw.value

        if content_type_expr is not None:
            ct_val = _string_constant(content_type_expr)
            if ct_val is not None:
                media = _media_type(ct_val)
                if media in HTML_MEDIA_TYPES:
                    # Reported by html_content_type in keyword/arg check below.
                    return
                if media in SAFE_CONTENT_TYPES:
                    return
            self._record("http_response_implicit_html", node.lineno)
            return

        content_expr: ast.expr | None = node.args[0] if node.args else None
        if content_expr is None:
            for kw in node.keywords:
                if kw.arg == "content":
                    content_expr = kw.value
                    break
        if content_expr is None or _is_empty_content(content_expr):
            return
        self._record("http_response_implicit_html", node.lineno)

    def visit_Call(self, node: ast.Call) -> None:
        rule, is_http = self._call_rule_and_is_http(node.func)
        if rule is not None:
            self._record(rule, node.lineno)
        if is_http:
            self._check_http_response(node)
            if len(node.args) >= 2:
                ct_val = _string_constant(node.args[1])
                if ct_val is not None and _media_type(ct_val) in HTML_MEDIA_TYPES:
                    self._record("html_content_type", node.args[1].lineno)

        for kw in node.keywords:
            if kw.arg in ("content_type", "mimetype"):
                ct_val = _string_constant(kw.value)
                if ct_val is not None and _media_type(ct_val) in HTML_MEDIA_TYPES:
                    self._record("html_content_type", kw.value.lineno)
        self.generic_visit(node)

    def _check_header_mapping(self, key: ast.expr | None, value: ast.expr | None) -> None:
        key_str = _string_constant(key)
        val_str = _string_constant(value)
        if key_str is None or val_str is None:
            return
        if (
            key_str.strip().lower() in ("content-type", "content_type")
            and _media_type(val_str) in HTML_MEDIA_TYPES
        ):
            self._record("html_content_type", value.lineno if value else 1)

    def visit_Assign(self, node: ast.Assign) -> None:
        for target in node.targets:
            if isinstance(target, ast.Subscript):
                self._check_header_mapping(target.slice, node.value)
        self.generic_visit(node)

    def visit_AnnAssign(self, node: ast.AnnAssign) -> None:
        if isinstance(node.target, ast.Subscript) and node.value is not None:
            self._check_header_mapping(node.target.slice, node.value)
        self.generic_visit(node)

    def visit_Dict(self, node: ast.Dict) -> None:
        for key, value in zip(node.keys, node.values, strict=True):
            self._check_header_mapping(key, value)
        self.generic_visit(node)

    def visit_JoinedStr(self, node: ast.JoinedStr) -> None:
        parts: list[str] = []
        for value in node.values:
            if isinstance(value, ast.Constant) and isinstance(value.value, str):
                self._joined_str_constants.add(id(value))
                parts.append(value.value)
            else:
                parts.append("{}")
        if INLINE_HTML_RE.search("".join(parts)):
            self._record("inline_html_literal", node.lineno)
        self.generic_visit(node)

    def visit_Constant(self, node: ast.Constant) -> None:
        if id(node) in self.docstrings or id(node) in self._joined_str_constants:
            return
        if isinstance(node.value, str):
            text = node.value
        elif isinstance(node.value, bytes):
            text = node.value.decode("latin-1")
        else:
            return
        if INLINE_HTML_RE.search(text):
            self._record("inline_html_literal", node.lineno)


def scan_python_file(path: Path, rel_path: str) -> dict[str, list[int]]:
    source = path.read_text(encoding="utf-8")
    tree = ast.parse(source, filename=rel_path)
    scanner = _PythonHtmlScanner(rel_path, _docstring_nodes(tree))
    scanner.visit(tree)
    return {rule: sorted(lines) for rule, lines in scanner.hits.items()}


def load_allowlist(path: Path) -> tuple[dict[str, int], dict[str, dict[str, int]]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if data.get("version") != 1:
        raise ValueError(f"Unsupported allowlist version in {path}: {data.get('version')!r}")

    templates: dict[str, int] = {}
    for rel_path, entry in data.get("templates", {}).items():
        max_lines = entry.get("max_lines")
        if not isinstance(max_lines, int) or isinstance(max_lines, bool) or max_lines < 0:
            raise ValueError(f"Invalid max_lines for template {rel_path}: {max_lines!r}")
        templates[rel_path] = max_lines

    python_rules: dict[str, dict[str, int]] = {}
    for rel_path, entry in data.get("python_html_calls", {}).items():
        raw_rules = entry.get("rules")
        if not isinstance(raw_rules, dict) or not raw_rules:
            raise ValueError(f"Allowlist entry {rel_path} must declare non-empty 'rules' mapping.")
        parsed: dict[str, int] = {}
        for rule, count in raw_rules.items():
            if rule not in KNOWN_RULES:
                raise ValueError(f"Unknown rule {rule!r} in allowlist entry {rel_path}.")
            if not isinstance(count, int) or isinstance(count, bool) or count <= 0:
                raise ValueError(
                    f"Allowlist rule count for {rel_path} [{rule}] must be a positive int: "
                    f"{count!r}"
                )
            parsed[rule] = count
        python_rules[rel_path] = parsed

    return templates, python_rules


def _format_lines(lines: list[int]) -> str:
    shown = ", ".join(str(line) for line in lines[:5])
    if len(lines) > 5:
        shown += f", ... (+{len(lines) - 5} more)"
    return shown


def check_repository(root: Path, allowlist_path: Path | None = None) -> list[Violation]:
    root = root.resolve()
    allowlist_file = (
        allowlist_path.resolve()
        if allowlist_path is not None
        else root / "backend" / "scripts" / "legacy_html_allowlist.json"
    )
    apps_dir = root / "backend" / "apps"
    violations: list[Violation] = []

    if not allowlist_file.is_file():
        return [
            Violation(
                path=str(allowlist_file),
                line=1,
                rule="missing_allowlist",
                message="Legacy HTML allowlist file does not exist.",
                migration="Restore backend/scripts/legacy_html_allowlist.json.",
            )
        ]

    try:
        allowed_templates, allowed_python = load_allowlist(allowlist_file)
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        return [
            Violation(
                path=str(allowlist_file),
                line=1,
                rule="invalid_allowlist",
                message=f"Could not load legacy HTML allowlist: {exc}",
                migration="Fix backend/scripts/legacy_html_allowlist.json schema errors.",
            )
        ]

    if not apps_dir.is_dir():
        return [
            Violation(
                path="backend/apps",
                line=1,
                rule="missing_apps_dir",
                message=f"Scan directory not found: {apps_dir}",
                migration="Pass --root pointing at the repository root.",
            )
        ]

    seen_templates: set[str] = set()
    seen_python: set[str] = set()

    for file_path in sorted(apps_dir.rglob("*")):
        if not file_path.is_file():
            continue
        rel_to_apps = file_path.relative_to(apps_dir)
        if _is_excluded(rel_to_apps):
            continue
        rel_path = file_path.relative_to(root).as_posix()

        if file_path.suffix.lower() in HTML_EXTENSIONS:
            seen_templates.add(rel_path)
            try:
                line_count = len(file_path.read_text(encoding="utf-8").splitlines())
            except (OSError, UnicodeDecodeError) as exc:
                violations.append(
                    Violation(
                        path=rel_path,
                        line=1,
                        rule="unreadable_template",
                        message=f"Could not read template file: {exc}",
                        migration=migration_hint(rel_path),
                    )
                )
                continue

            if rel_path not in allowed_templates:
                violations.append(
                    Violation(
                        path=rel_path,
                        line=1,
                        rule="new_html_template",
                        message=(
                            f"New Django HTML template ({line_count} lines) is not in "
                            "backend/scripts/legacy_html_allowlist.json."
                        ),
                        migration=migration_hint(rel_path),
                    )
                )
            elif line_count > allowed_templates[rel_path]:
                ceiling = allowed_templates[rel_path]
                violations.append(
                    Violation(
                        path=rel_path,
                        line=ceiling + 1,
                        rule="template_ceiling_exceeded",
                        message=(
                            f"Legacy Django template grew from max_lines={ceiling} to "
                            f"{line_count} lines. Do not expand legacy templates."
                        ),
                        migration=migration_hint(rel_path),
                    )
                )
        elif file_path.suffix == ".py":
            seen_python.add(rel_path)
            try:
                hits = scan_python_file(file_path, rel_path)
            except (OSError, UnicodeDecodeError, SyntaxError) as exc:
                violations.append(
                    Violation(
                        path=rel_path,
                        line=getattr(exc, "lineno", 1) or 1,
                        rule="unparseable_python",
                        message=f"Could not parse Python file: {exc}",
                        migration="Fix the syntax or encoding error so HTML checks can run.",
                    )
                )
                continue

            expected_rules = allowed_python.get(rel_path, {})
            for rule in sorted(set(hits) | set(expected_rules)):
                lines = hits.get(rule, [])
                actual = len(lines)
                allowed = expected_rules.get(rule, 0)
                if actual > allowed:
                    line_no = lines[allowed] if allowed < len(lines) else lines[-1]
                    if allowed == 0:
                        message = (
                            f"Disallowed Python HTML pattern `{rule}` ({actual} occurrence(s) "
                            f"at line(s) {_format_lines(lines)})."
                        )
                    else:
                        message = (
                            f"Legacy Python HTML pattern `{rule}` increased from {allowed} to "
                            f"{actual} occurrence(s) (line(s) {_format_lines(lines)})."
                        )
                    violations.append(
                        Violation(
                            path=rel_path,
                            line=line_no,
                            rule=rule,
                            message=message,
                            migration=migration_hint(rel_path),
                        )
                    )
                elif actual < allowed:
                    violations.append(
                        Violation(
                            path=rel_path,
                            line=1,
                            rule="stale_python_allowlist",
                            message=(
                                f"Legacy Python HTML pattern `{rule}` decreased from {allowed} "
                                f"to {actual} occurrence(s). Ratchet the allowlist down."
                            ),
                            migration=shrink_hint(rel_path),
                        )
                    )

    for rel_path in sorted(set(allowed_templates) - seen_templates):
        violations.append(
            Violation(
                path=rel_path,
                line=1,
                rule="stale_template_allowlist",
                message=(
                    f"Allowlisted template no longer exists on disk "
                    f"(max_lines={allowed_templates[rel_path]})."
                ),
                migration=shrink_hint(rel_path),
            )
        )

    for rel_path in sorted(set(allowed_python) - seen_python):
        violations.append(
            Violation(
                path=rel_path,
                line=1,
                rule="stale_python_allowlist",
                message="Allowlisted Python file no longer exists on disk.",
                migration=shrink_hint(rel_path),
            )
        )

    return violations


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Prevent new or expanded Django product HTML in backend/apps/."
    )
    default_root = Path(__file__).resolve().parents[2]
    parser.add_argument(
        "--root",
        type=Path,
        default=default_root,
        help="Repository root directory (defaults to the repo containing this script).",
    )
    parser.add_argument(
        "--allowlist",
        type=Path,
        default=None,
        help=(
            "Path to legacy_html_allowlist.json "
            "(defaults to <root>/backend/scripts/legacy_html_allowlist.json)."
        ),
    )
    args = parser.parse_args(argv)

    violations = check_repository(args.root, args.allowlist)
    if not violations:
        print("OK: no new or expanded Django product HTML detected.")
        return 0

    print(
        f"FAILED: {len(violations)} Django product HTML guard violation(s) detected:\n",
        file=sys.stderr,
    )
    in_gha = os.environ.get("GITHUB_ACTIONS") == "true"
    for item in violations:
        if in_gha:
            escaped_msg = f"[{item.rule}] {item.message} Migrate: {item.migration}".replace(
                "\n", " "
            )
            print(
                f"::error file={item.path},line={item.line}::{escaped_msg}",
                file=sys.stderr,
            )
        print(item.format(), file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
