import hashlib
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

CHECK = Path(__file__).with_name("check_django_html.py")
MANIFEST = "django_html_legacy_exceptions.yaml"


@pytest.fixture
def backend(tmp_path):
    (tmp_path / "apps").mkdir()
    (tmp_path / MANIFEST).write_text("exceptions: []\n")
    return tmp_path


def check(backend, *args):
    return subprocess.run(
        [sys.executable, CHECK, "--root", backend, *args],
        check=False,
        capture_output=True,
        text=True,
    )


def test_inline_response(backend):
    (backend / "apps/views.py").write_text(
        'def view(request):\n    return HttpResponse(\n        f"<div>{request.user}</div>"\n    )'
    )
    result = check(backend)
    assert result.returncode == 1
    assert "apps/views.py:2" in result.stderr
    assert "Next.js" in result.stderr
    assert "src/app" in result.stderr


@pytest.mark.parametrize("path", ["apps/shop/templates/_card.html", "templates/page.html"])
def test_new_template(backend, path):
    template = backend / path
    template.parent.mkdir(parents=True)
    template.write_text("<p>New</p>")
    result = check(backend)
    assert result.returncode == 1
    assert path in result.stderr


def legacy_template(backend):
    template = backend / "templates/old.html"
    template.parent.mkdir()
    template.write_text("<p>Legacy</p>")
    entry = {
        "path": "templates/old.html",
        "sha256": hashlib.sha256(template.read_bytes()).hexdigest(),
    }
    (backend / MANIFEST).write_text(yaml.safe_dump({"exceptions": [entry]}))
    return template


def test_retirement_requires_removing_exception(backend):
    template = legacy_template(backend)
    assert check(backend).returncode == 0
    template.write_text("<p>Legacy</p><form></form>")
    assert check(backend).returncode == 1
    template.unlink()
    assert "remove" in check(backend).stderr
    (backend / MANIFEST).write_text("exceptions: []")
    assert check(backend).returncode == 0


def test_cannot_approve_new_screen_in_same_change(backend):
    legacy_template(backend)
    base = backend / "base.yaml"
    base.write_text("exceptions: []")
    result = check(backend, "--base", base)
    assert result.returncode == 1
    assert "templates/old.html" in result.stderr


def test_non_product_routes(backend):
    admin = backend / "apps/shop/templates/admin/index.html"
    admin.parent.mkdir(parents=True)
    admin.write_text("<p>Administration</p>")
    (backend / "apps/shop/admin.py").write_text('format_html("<a>link</a>")')
    (backend / "apps/shop/views.py").write_text("""
def api(request):
    data = JsonResponse(serializer.render(request))
    return JsonResponse({"label": "<div>"})
def download(request):
    return FileResponse(open("report.csv", "rb"), as_attachment=True)
def callback(request):
    return HttpResponse("accepted", status=202)
""")
    assert check(backend).returncode == 0


@pytest.mark.parametrize(
    "source",
    [
        'body: str = "<h1>New</h1>"\nreturn HttpResponse(body)',
        'return render_console(request, "accounts/console_queue.html", {})',
        'return HttpResponse(html.format_html("<div>{}</div>", title))',
        'body = "<section>new</section>"\nreturn HttpResponse(body)',
        'return TemplateView.as_view(template_name="existing.html")',
        'return HttpResponse(b"<p>new</p>")',
        'return render(request, "existing.html")',
        'return HttpResponse(format_html("<button>{}</button>", title))',
    ],
)
def test_new_rendering_in_python(backend, source):
    (backend / "apps/views.py").write_text(
        "def view(request):\n    " + source.replace("\n", "\n    ")
    )
    result = check(backend)
    assert result.returncode == 1
    assert result.stderr.count("apps/views.py:") == 1


def test_explicit_non_html_content_types(backend):
    (backend / "apps/views.py").write_text("""
def api(request):
    data = JsonResponse(serializer.render(request))
    return HttpResponse('{"label":"<div>"}', content_type="application/json")
def download(request):
    return HttpResponse("<html>example</html>", content_type="text/plain")
""")
    assert check(backend).returncode == 0


def test_simulator_exception_does_not_allow_another_response(backend):
    import ast
    import hashlib

    path = "apps/orders/hosted_simulator.py"
    original = 'def legacy(request): return HttpResponse("<b>Old</b>")\n'
    tree = ast.parse(original)
    call = next(node for node in ast.walk(tree) if isinstance(node, ast.Call))
    digest = hashlib.sha256(ast.dump(call, include_attributes=False).encode()).hexdigest()
    (backend / MANIFEST).write_text(
        yaml.safe_dump(
            {
                "exceptions": [
                    {
                        "path": path,
                        "sha256": digest,
                        "kind": "python",
                        "reason": "Synthetic legacy HTML call fixture",
                        "migration": "Next.js",
                    }
                ]
            }
        )
    )
    source = backend / path
    source.parent.mkdir()
    source.write_text(original)
    assert check(backend).returncode == 0
    source.write_text(original + '\ndef extra(request): return HttpResponse("<b>New</b>")\n')
    result = check(backend)
    assert result.returncode == 1
    assert path in result.stderr
