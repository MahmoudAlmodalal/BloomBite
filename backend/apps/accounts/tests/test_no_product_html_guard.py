"""Tests for the Django product HTML CI guard and its ratchet-down allowlist."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[4]
SCRIPT_PATH = REPO_ROOT / "backend" / "scripts" / "check_no_product_html.py"
sys.path.insert(0, str(SCRIPT_PATH.parent))

import check_no_product_html as guard


def _write_fixture(
    root: Path,
    *,
    templates: dict[str, str] | None = None,
    python_files: dict[str, str] | None = None,
    allowlist_templates: dict[str, int] | None = None,
    allowlist_python: dict[str, dict[str, int]] | None = None,
    extra_files: dict[str, str] | None = None,
) -> Path:
    apps_dir = root / "backend" / "apps"
    apps_dir.mkdir(parents=True, exist_ok=True)
    for rel, content in (templates or {}).items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
    for rel, content in (python_files or {}).items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
    for rel, content in (extra_files or {}).items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")

    allowlist = {
        "version": 1,
        "description": "Test fixture allowlist.",
        "templates": {
            rel: {"max_lines": max_lines, "kind": "template", "migrate_to": "src/app/(dashboard)/..."}
            for rel, max_lines in (allowlist_templates or {}).items()
        },
        "python_html_calls": {
            rel: {"rules": rules, "migrate_to": "src/app/(dashboard)/..."}
            for rel, rules in (allowlist_python or {}).items()
        },
    }
    allowlist_path = root / "backend" / "scripts" / "legacy_html_allowlist.json"
    allowlist_path.parent.mkdir(parents=True, exist_ok=True)
    allowlist_path.write_text(json.dumps(allowlist, indent=2) + "\n", encoding="utf-8")
    return allowlist_path


def _run_cli(root: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(SCRIPT_PATH), "--root", str(root)],
        capture_output=True,
        text=True,
        check=False,
    )


def test_real_repository_baseline_passes() -> None:
    result = _run_cli(REPO_ROOT)
    assert result.returncode == 0, result.stderr
    assert "OK:" in result.stdout


def test_clean_fixture_baseline_passes(tmp_path: Path) -> None:
    _write_fixture(
        tmp_path,
        templates={
            "backend/apps/accounts/templates/accounts/console_queue.html": "<h1>Legacy</h1>\n<p>ok</p>\n"
        },
        python_files={
            "backend/apps/accounts/console.py": (
                "from django.shortcuts import render\n"
                "def view(request):\n"
                '    return render(request, "accounts/console_queue.html", {})\n'
            ),
            "backend/apps/orders/hosted_simulator.py": (
                "from django.http import HttpResponse\n"
                "from django.utils.html import format_html\n"
                "def simulator(request):\n"
                '    return HttpResponse(format_html("<!doctype html><h1>Pay</h1>"))\n'
            ),
        },
        allowlist_templates={
            "backend/apps/accounts/templates/accounts/console_queue.html": 2,
        },
        allowlist_python={
            "backend/apps/accounts/console.py": {"render": 1},
            "backend/apps/orders/hosted_simulator.py": {
                "format_html": 1,
                "http_response_implicit_html": 1,
                "inline_html_literal": 1,
            },
        },
    )
    assert guard.check_repository(tmp_path) == []


def test_new_template_fails_with_migration_guidance(tmp_path: Path) -> None:
    _write_fixture(
        tmp_path,
        templates={
            "backend/apps/promotions/templates/promotions/new_screen.html": "<div>new</div>\n"
        },
    )
    result = _run_cli(tmp_path)
    assert result.returncode == 1
    assert "backend/apps/promotions/templates/promotions/new_screen.html:1" in result.stderr
    assert "new_html_template" in result.stderr
    assert "src/app/(dashboard)/promotions/..." in result.stderr
    assert "docs/backend/openapi.yaml" in result.stderr


@pytest.mark.parametrize(
    ("rel_path", "source", "expected_rule", "expected_migration"),
    [
        (
            "backend/apps/orders/views.py",
            (
                "from django.http import HttpResponse\n"
                "def bad(request):\n"
                '    return HttpResponse("<p>hi</p>", content_type="text/html; charset=utf-8")\n'
            ),
            "html_content_type",
            "src/app/(dashboard)/orders/...",
        ),
        (
            "backend/apps/orders/hosted_simulator.py",
            (
                "from django.http import HttpResponse\n"
                "def bad(request):\n"
                '    return HttpResponse("<!doctype html><h1>Pay</h1>")\n'
            ),
            "inline_html_literal",
            "src/app/(payment)/...",
        ),
        (
            "backend/apps/finance/views.py",
            (
                "from django.utils.html import format_html\n"
                "def bad(request):\n"
                '    return format_html("<span>{}</span>", "x")\n'
            ),
            "format_html",
            "src/app/(dashboard)/finance/...",
        ),
        (
            "backend/apps/support/views.py",
            (
                "from django.shortcuts import render as r\n"
                "def bad(request):\n"
                '    return r(request, "support/new.html", {})\n'
            ),
            "render",
            "src/app/(dashboard)/support/...",
        ),
        (
            "backend/apps/reports/views.py",
            (
                "from django.template.loader import render_to_string\n"
                "def bad(request):\n"
                '    return render_to_string("reports/x.html", {})\n'
            ),
            "render_to_string",
            "src/app/(dashboard)/reports/...",
        ),
        (
            "backend/apps/delivery/views.py",
            (
                "from django.utils.safestring import mark_safe\n"
                "def bad(request):\n"
                '    return mark_safe("<div>hi</div>")\n'
            ),
            "mark_safe",
            "src/app/(dashboard)/admin/delivery/...",
        ),
        (
            "backend/apps/accounts/views.py",
            (
                "from django.template.response import TemplateResponse\n"
                "def bad(request):\n"
                '    return TemplateResponse(request, "accounts/x.html", {})\n'
            ),
            "template_response",
            "src/app/(dashboard)/admin/...",
        ),
        (
            "backend/apps/orders/views.py",
            (
                "from apps.accounts.console import render_console\n"
                "def bad(request):\n"
                '    return render_console(request, "orders/console_orders.html", {})\n'
            ),
            "render_console",
            "src/app/(dashboard)/orders/...",
        ),
        (
            "backend/apps/orders/views.py",
            (
                "from django.http import HttpResponse\n"
                "def bad(request):\n"
                '    response = HttpResponse(b"ok", content_type="application/octet-stream")\n'
                '    response["Content-Type"] = "text/html"\n'
                "    return response\n"
            ),
            "html_content_type",
            "src/app/(dashboard)/orders/...",
        ),
        (
            "backend/apps/orders/views.py",
            (
                "def bad(name):\n"
                '    return f"<div>{name}</div>"\n'
            ),
            "inline_html_literal",
            "src/app/(dashboard)/orders/...",
        ),
    ],
)
def test_new_python_html_patterns_fail(
    tmp_path: Path,
    rel_path: str,
    source: str,
    expected_rule: str,
    expected_migration: str,
) -> None:
    _write_fixture(tmp_path, python_files={rel_path: source})
    result = _run_cli(tmp_path)
    assert result.returncode == 1
    assert expected_rule in result.stderr
    assert rel_path in result.stderr
    assert expected_migration in result.stderr
    assert "docs/backend/openapi.yaml" in result.stderr


def test_expanding_allowlisted_template_fails(tmp_path: Path) -> None:
    rel = "backend/apps/finance/templates/finance/terms.html"
    _write_fixture(
        tmp_path,
        templates={rel: "<h1>Terms</h1>\n<p>line 2</p>\n<p>line 3</p>\n"},
        allowlist_templates={rel: 2},
    )
    violations = guard.check_repository(tmp_path)
    assert len(violations) == 1
    assert violations[0].rule == "template_ceiling_exceeded"
    assert violations[0].path == rel
    assert violations[0].line == 3
    assert "src/app/(dashboard)/finance/..." in violations[0].migration


def test_expanding_allowlisted_python_html_count_fails(tmp_path: Path) -> None:
    rel = "backend/apps/accounts/console.py"
    _write_fixture(
        tmp_path,
        python_files={
            rel: (
                "from django.shortcuts import render\n"
                "def a(request):\n"
                '    return render(request, "a.html", {})\n'
                "def b(request):\n"
                '    return render(request, "b.html", {})\n'
            )
        },
        allowlist_python={rel: {"render": 1}},
    )
    violations = guard.check_repository(tmp_path)
    assert len(violations) == 1
    assert violations[0].rule == "render"
    assert violations[0].path == rel
    assert violations[0].line == 5
    assert "increased from 1 to 2" in violations[0].message


def test_adding_non_html_lines_to_allowlisted_python_passes(tmp_path: Path) -> None:
    rel = "backend/apps/accounts/console.py"
    _write_fixture(
        tmp_path,
        python_files={
            rel: (
                "from django.http import JsonResponse\n"
                "from django.shortcuts import render\n"
                "def wants_json(request):\n"
                '    accept = request.headers.get("Accept", "")\n'
                '    return "application/json" in accept and "text/html" not in accept\n'
                "def api_view(request):\n"
                '    return JsonResponse({"ok": True})\n'
                "def legacy_view(request):\n"
                '    return render(request, "a.html", {})\n'
            )
        },
        allowlist_python={rel: {"render": 1}},
    )
    assert guard.check_repository(tmp_path) == []


def test_deleting_template_requires_shrinking_allowlist(tmp_path: Path) -> None:
    rel = "backend/apps/delivery/templates/delivery/console.html"
    _write_fixture(tmp_path, allowlist_templates={rel: 54})
    violations = guard.check_repository(tmp_path)
    assert len(violations) == 1
    assert violations[0].rule == "stale_template_allowlist"
    assert "legacy_html_allowlist.json" in violations[0].migration

    _write_fixture(tmp_path)
    assert guard.check_repository(tmp_path) == []


def test_deleting_or_reducing_python_html_requires_shrinking_allowlist(tmp_path: Path) -> None:
    rel = "backend/apps/orders/hosted_simulator.py"
    _write_fixture(
        tmp_path,
        python_files={rel: 'from django.http import JsonResponse\ndef cb(r):\n    return JsonResponse({"ok": True})\n'},
        allowlist_python={rel: {"format_html": 1, "http_response_implicit_html": 1}},
    )
    violations = guard.check_repository(tmp_path)
    assert {v.rule for v in violations} == {"stale_python_allowlist"}
    assert len(violations) == 2

    _write_fixture(
        tmp_path,
        python_files={rel: 'from django.http import JsonResponse\ndef cb(r):\n    return JsonResponse({"ok": True})\n'},
    )
    assert guard.check_repository(tmp_path) == []


def test_json_csv_jpeg_204_callbacks_docstrings_tests_and_admin_pass(tmp_path: Path) -> None:
    _write_fixture(
        tmp_path,
        python_files={
            "backend/apps/orders/api.py": (
                '"""Returns JSON, never <!doctype html><html><body>x</body></html>."""\n'
                "import hmac\n"
                "from django.http import HttpResponse, JsonResponse\n"
                "def json_view(request):\n"
                '    return JsonResponse({"ok": True})\n'
                "def csv_view(request):\n"
                '    return HttpResponse("a,b\\n1,2\\n", content_type="text/csv; charset=utf-8")\n'
                "def jpeg_view(request):\n"
                '    return HttpResponse(b"\\xff\\xd8", content_type="image/jpeg")\n'
                "def no_content_view(request):\n"
                "    return HttpResponse(status=204)\n"
                "def callback_view(request):\n"
                '    sig = hmac.digest(b"secret", request.body, "sha256").hex()\n'
                '    return JsonResponse({"received": bool(sig)})\n'
            ),
            "backend/apps/orders/tests/test_views.py": (
                'from django.http import HttpResponse\n'
                'def helper():\n'
                '    return HttpResponse("<html>test fixture</html>", content_type="text/html")\n'
            ),
            "backend/apps/orders/migrations/0001_initial.py": (
                'NOTE = "<div>migration fixture</div>"\n'
            ),
        },
        templates={
            "backend/apps/orders/tests/fixtures/sample.html": "<html>fixture</html>\n",
        },
        extra_files={
            "backend/config/urls.py": (
                "from django.contrib import admin\n"
                "from django.urls import path\n"
                'urlpatterns = [path("django-admin/", admin.site.urls)]\n'
            ),
        },
    )
    assert guard.check_repository(tmp_path) == []


def test_github_actions_annotations_emitted(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    _write_fixture(
        tmp_path,
        templates={"backend/apps/accounts/templates/accounts/extra.html": "<p>bad</p>\n"},
    )
    monkeypatch.setenv("GITHUB_ACTIONS", "true")
    result = _run_cli(tmp_path)
    assert result.returncode == 1
    assert "::error file=backend/apps/accounts/templates/accounts/extra.html,line=1::" in result.stderr
