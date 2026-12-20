"""Check Django product HTML against reviewed legacy content."""

import argparse
import ast
import hashlib
import re
import sys
from collections import Counter
from pathlib import Path

import yaml

MANIFEST = "django_html_legacy_exceptions.yaml"
HTML = re.compile(r"<(?:!doctype\b|[a-z][\w:-]*(?:\s|/?>))", re.IGNORECASE)
RENDERERS = {
    "render",
    "render_console",
    "render_to_string",
    "TemplateResponse",
    "SimpleTemplateResponse",
    "TemplateView",
    "format_html",
    "format_html_join",
    "mark_safe",
}


def has_html(node):
    for part in ast.walk(node):
        if not isinstance(part, ast.Constant) or not isinstance(part.value, (str, bytes)):
            continue
        if HTML.search(str(part.value)) or str(part.value).lower().startswith("text/html"):
            return True
    return False


def python_html(path):
    tree = ast.parse(path.read_text(), filename=str(path))
    aliases = {
        name.asname: name.name
        for node in ast.walk(tree)
        if isinstance(node, ast.ImportFrom)
        for name in node.names
        if name.asname
    }

    def call_name(call):
        func = ast.unparse(call.func).removesuffix(".as_view")
        module, _, name = func.rpartition(".")
        if name == "render" and module and module not in {"django.shortcuts", "shortcuts"}:
            return None
        return aliases.get(name, name)

    bodies = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign):
            targets = node.targets
        elif isinstance(node, ast.AnnAssign) and node.value:
            targets = [node.target]
        else:
            continue
        if has_html(node.value):
            for target in targets:
                if isinstance(target, ast.Name):
                    bodies[target.id] = node.value
    for call in ast.walk(tree):
        if not isinstance(call, ast.Call):
            continue
        name = call_name(call)
        if name in {"HttpResponse", "StreamingHttpResponse"}:
            keywords = {kw.arg: kw.value for kw in call.keywords}
            mime = keywords.get("content_type")
            if isinstance(mime, ast.Constant) and isinstance(mime.value, str):
                if mime.value.partition(";")[0].strip().lower() not in {
                    "text/html",
                    "application/xhtml+xml",
                }:
                    continue
                yield call.lineno, ast.dump(call).encode()
                continue
            body = call.args[0] if call.args else keywords.get("content")
            if isinstance(body, ast.Name) and body.id in bodies:
                yield call.lineno, ast.dump(bodies[body.id]).encode()
                continue
            if isinstance(body, ast.Call) and call_name(body) in RENDERERS:
                continue  # Count the inner renderer once.
            if not has_html(call):
                continue
        elif name not in RENDERERS:
            continue
        yield call.lineno, ast.dump(call).encode()


def inventory(root):
    for folder in ("apps", "config", "templates"):
        for path in sorted((root / folder).rglob("*")):
            relative = path.relative_to(root)
            if "tests" in relative.parts or path.name in {"tests.py", "conftest.py", "admin.py"}:
                continue
            if (
                path.suffix.lower() in {".html", ".htm", ".jinja", ".jinja2"}
                and "templates" in relative.parts
                and relative.parts[relative.parts.index("templates") + 1] != "admin"
            ):
                yield str(relative), 1, hashlib.sha256(path.read_bytes()).hexdigest()
            if path.suffix == ".py":
                for line, content in python_html(path):
                    yield str(relative), line, hashlib.sha256(content).hexdigest()


def exceptions(path):
    entries = yaml.safe_load(path.read_text())["exceptions"]
    return Counter((entry["path"], entry["sha256"]) for entry in entries)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--base", type=Path, help="Reviewed manifest from the base revision")
    args = parser.parse_args()
    allowed = exceptions(args.root / MANIFEST)
    errors = []
    if args.base:
        for path, _ in allowed - exceptions(args.base):
            errors.append(f"{MANIFEST}: cannot expand legacy exception for {path}")
    for path, line, digest in inventory(args.root):
        if allowed[path, digest]:
            allowed[path, digest] -= 1
        else:
            errors.append(f"{path}:{line}: new or changed Django product HTML")
    for path, digest in allowed.elements():
        errors.append(f"{MANIFEST}: remove stale exception for {path} (sha256 {digest[:12]}…)")
    if errors:
        print(*errors, sep="\n", file=sys.stderr)
        print(
            "Build the screen in Next.js under src/app and expose a Django JSON API. "
            "See https://github.com/MahmoudAlmodalal/BloomBite/issues/121",
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
