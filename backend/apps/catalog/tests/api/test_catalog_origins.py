import pytest

from .helpers import DETAIL, LIST

ORIGIN = "http://localhost:7357"


@pytest.mark.parametrize("path,status", [(LIST, 200), (DETAIL, 200), (f"{LIST}/gone", 404)])
def test_trusted_web_origin_can_read_catalog_responses(client, seeded, settings, path, status):
    settings.CATALOG_CORS_ALLOWED_ORIGINS = [ORIGIN]
    response = client.get(path, HTTP_ORIGIN=ORIGIN)
    assert response.status_code == status
    assert response["Cache-Control"] == "no-store"
    assert response["Access-Control-Allow-Origin"] == ORIGIN
    assert "Origin" in response["Vary"]
    assert "Access-Control-Allow-Credentials" not in response


@pytest.mark.parametrize("origin", [None, "http://localhost:7358", "null", "*"])
def test_other_origins_get_no_browser_access(client, seeded, settings, origin):
    settings.CATALOG_CORS_ALLOWED_ORIGINS = [ORIGIN, "*"]
    headers = {"HTTP_ORIGIN": origin} if origin else {}
    response = client.get(LIST, **headers)
    assert response.status_code == 200
    assert "Access-Control-Allow-Origin" not in response
    assert "Origin" in response["Vary"]


def test_origin_allowlist_is_scoped_to_catalog_reads(client, seeded, settings):
    settings.CATALOG_CORS_ALLOWED_ORIGINS = [ORIGIN]
    write = client.post(DETAIL, HTTP_ORIGIN=ORIGIN)
    assert write.status_code == 405
    assert "Access-Control-Allow-Origin" not in write
    assert "Access-Control-Allow-Origin" not in client.get("/health/ready", HTTP_ORIGIN=ORIGIN)
