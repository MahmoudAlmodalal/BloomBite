from pathlib import Path

import yaml
from django.conf import settings
from jsonschema import Draft202012Validator, FormatChecker

DOCS = Path(settings.BASE_DIR).parent / "docs" / "backend"
SPEC = yaml.safe_load((DOCS / "openapi.yaml").read_text())
LIST = "/api/v1/restaurants"
DETAIL = f"{LIST}/samboro-ramen"


def check_schema(payload, schema):
    Draft202012Validator(
        {"components": SPEC["components"], **schema}, format_checker=FormatChecker()
    ).validate(payload)


def read(client, url=DETAIL, status=200, **headers):
    response = client.get(url, **headers)
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json"
    assert response["Cache-Control"] == "no-store"
    path = "/restaurants" if url == LIST else "/restaurants/{slug}"
    definition = SPEC["paths"][path]["get"]["responses"][str(status)]
    if "$ref" in definition:
        definition = SPEC["components"]["responses"][definition["$ref"].split("/")[-1]]
    data = response.json()
    check_schema(data, definition["content"]["application/json"]["schema"])
    return data
