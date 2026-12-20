import re
from pathlib import Path
from urllib.parse import urlsplit

import yaml
from django.conf import settings
from jsonschema import Draft202012Validator, FormatChecker

DOCS = Path(settings.BASE_DIR).parent / "docs" / "backend"
SPEC = yaml.safe_load((DOCS / "openapi.yaml").read_text())
LIST = "/api/v1/restaurants"
DETAIL = f"{LIST}/samboro-ramen"
DISCOVERY = "/api/v1/discovery/search"


def check_schema(payload, schema):
    Draft202012Validator(
        {"components": SPEC["components"], **schema}, format_checker=FormatChecker()
    ).validate(payload)


def check_get_response(response, url, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    path = urlsplit(url).path.removeprefix("/api/v1")
    if path not in SPEC["paths"] and re.fullmatch(r"/restaurants/[^/]+", path):
        path = "/restaurants/{slug}"
    definition = SPEC["paths"][path]["get"]["responses"][str(status)]
    if "$ref" in definition:
        definition = SPEC["components"]["responses"][definition["$ref"].split("/")[-1]]
    data = response.json()
    check_schema(data, definition["content"]["application/json"]["schema"])
    return data


def read(client, url=DETAIL, status=200, params=None, **headers):
    response = client.get(url, params or {}, **headers)
    data = check_get_response(response, url, status)
    assert response["Cache-Control"] == "no-store"
    return data
