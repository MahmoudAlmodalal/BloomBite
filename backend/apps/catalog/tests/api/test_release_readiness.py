import pytest

pytestmark = pytest.mark.django_db


@pytest.fixture
def staging(settings):
    settings.DJANGO_ENV = "staging"
    settings.SECRET_KEY = "x" * 64
    settings.SESSION_COOKIE_SECURE = settings.CSRF_COOKIE_SECURE = True
    settings.ALLOWED_HOSTS = ["testserver"]
    settings.CSRF_TRUSTED_ORIGINS = ["https://web.example.test"]
    settings.CATALOG_CORS_ALLOWED_ORIGINS = []
    settings.CATALOG_MEDIA_ORIGIN = "https://media.example.test"
    settings.DELIVERY_ACCESS_FILE = ""
    settings.PAYMENT_SANDBOX_APPROVED = False
    return settings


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
    ],
)
def test_unready_without_exposing_configuration(client, staging, key, value):
    setattr(staging, key, value)
    response = client.get("/health/ready")
    assert response.status_code == 503
    assert response.json() == {"ready": False}
    assert "no-store" in response["Cache-Control"]
