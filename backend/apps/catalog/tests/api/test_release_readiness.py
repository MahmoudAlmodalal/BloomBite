import pytest


@pytest.fixture
def staging(settings, tmp_path):
    settings.DJANGO_ENV = "staging"
    settings.SECRET_KEY = "x" * 64
    settings.SESSION_COOKIE_SECURE = settings.CSRF_COOKIE_SECURE = True
    settings.ALLOWED_HOSTS = ["testserver"]
    settings.CSRF_TRUSTED_ORIGINS = ["https://web.example.test"]
    settings.CATALOG_CORS_ALLOWED_ORIGINS = []
    settings.CATALOG_MEDIA_ORIGIN = "https://media.example.test"
    settings.DELIVERY_ACCESS_FILE = tmp_path / "access.json"
    settings.DELIVERY_ACCESS_FILE.write_text('[["31.500000","34.5"]]')
    settings.DELIVERY_GEOCODER = "apps.accounts.geocoding.local_search"
    settings.DELIVERY_PLACES_FILE = ""
    settings.PAYMENT_SANDBOX_APPROVED = False
    return settings


@pytest.mark.django_db
def test_isolated_environment_ready(client, staging):
    assert client.get("/health/ready").json() == {"ready": True}


@pytest.mark.parametrize(
    "key,value",
    [
        ("DJANGO_ENV", "prodution"),
        ("ALLOWED_HOSTS", ["*"]),
        ("ALLOWED_HOSTS", ["testserver", ".example.test"]),
        ("ALLOWED_HOSTS", ["testserver", "127.0.0.1"]),
        ("ALLOWED_HOSTS", ["testserver", "localhost"]),
        ("CATALOG_MEDIA_ORIGIN", "https://127.0.0.2"),
        ("SECRET_KEY", "temporary"),
        ("CSRF_TRUSTED_ORIGINS", []),
        ("CSRF_TRUSTED_ORIGINS", ["http://web.example.test"]),
        ("CATALOG_CORS_ALLOWED_ORIGINS", ["*"]),
        ("CATALOG_MEDIA_ORIGIN", "https://user:password@media.example.test"),
        ("CATALOG_MEDIA_ORIGIN", "https://localhost"),
        ("PAYMENT_SANDBOX_APPROVED", True),
        ("SESSION_COOKIE_SECURE", False),
        ("CSRF_COOKIE_SECURE", False),
        ("DELIVERY_ACCESS_FILE", "scripts/sample_access.json"),
        ("DELIVERY_ACCESS_FILE", ""),
        ("DELIVERY_ACCESS_FILE", "nonexistent.json"),
        ("DELIVERY_PLACES_FILE", "nonexistent.json"),
        ("DELIVERY_GEOCODER", "apps.accounts.no_such_provider"),
        ("DELIVERY_GEOCODER", "apps.accounts.geocoding.urlpatterns"),
    ],
)
def test_unready_without_exposing_configuration(client, staging, key, value):
    setattr(staging, key, value)
    response = client.get("/health/ready")
    assert response.status_code == 503
    assert response.json() == {"ready": False}
    assert "no-store" in response["Cache-Control"]


@pytest.mark.parametrize(
    "index",
    ["[]", "{}", "[", '[["31","34"],["91","34"]]', '[["31", 34]]', '[["31","34","35"]]'],
)
def test_rejects_invalid_access_data(client, staging, index):
    staging.DELIVERY_ACCESS_FILE.write_text(index)
    response = client.get("/health/ready")
    assert response.status_code == 503
    assert response.json() == {"ready": False}


def test_deployed_access_rejects_sample_symlinks(client, staging, tmp_path):
    link = tmp_path / "operator.json"
    link.symlink_to(staging.BASE_DIR / "scripts" / "sample_access.json")
    staging.DELIVERY_ACCESS_FILE = link
    assert client.get("/health/ready").status_code == 503
    response = client.post(
        "/api/v1/delivery/confirm",
        {"address": "Market", "latitude": "31.5", "longitude": "34.5"},
        content_type="application/json",
    )
    assert response.status_code == 503
    assert response.json() == {"error": "validation_unavailable"}


def test_local_data_revalidated_after_replacement(staging, tmp_path):
    from config.readiness import configured

    places = tmp_path / "places.json"
    staging.DELIVERY_PLACES_FILE = places
    places.write_text('[{"label":"Market","latitude":"31","longitude":"34"}]')
    assert configured()
    places.write_text('[{"label":"Market","latitude":"31","longitude":"-181"}]')
    assert not configured()
    places.write_text("[]")
    assert configured()
    staging.DELIVERY_ACCESS_FILE.unlink()
    assert not configured()
