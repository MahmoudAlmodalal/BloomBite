from runpy import run_path

import pytest
from django.core.exceptions import ImproperlyConfigured
from django.test import Client


@pytest.mark.parametrize("environment", ["production", "staging", "development", "test"])
@pytest.mark.parametrize("trust", [True, False])
def test_ingress_tls_policy(settings, monkeypatch, environment, trust):
    monkeypatch.setenv("DJANGO_ENV", environment)
    monkeypatch.setenv("DJANGO_TRUST_PROXY_HTTPS", str(trust))
    monkeypatch.setenv("DJANGO_HSTS_SECONDS", "3600")
    monkeypatch.setenv("DJANGO_HSTS_PRELOAD", "false")
    config = run_path(str(settings.BASE_DIR / "config" / "settings.py"))
    for key in ("SECURE_SSL_REDIRECT", "SECURE_HSTS_SECONDS", "SECURE_PROXY_SSL_HEADER"):
        setattr(settings, key, config[key])
    client = Client()
    deployed = environment in ("production", "staging")
    path = "/api/v1/auth/csrf"
    assert client.get(path).status_code == (301 if deployed else 200)
    via_proxy = client.get(path, HTTP_X_FORWARDED_PROTO="https")
    assert via_proxy.status_code == (301 if deployed and not trust else 200)
    secure = client.get(path, secure=True)
    assert secure.status_code == 200
    assert secure["X-Frame-Options"] == "DENY"
    if deployed:
        assert secure["Strict-Transport-Security"] == "max-age=3600"
        if trust:
            assert via_proxy["Strict-Transport-Security"] == "max-age=3600"
    else:
        assert "Strict-Transport-Security" not in secure


def test_preload_requires_explicit_subdomain_coverage_and_long_lifetime(settings, monkeypatch):
    path = str(settings.BASE_DIR / "config" / "settings.py")
    monkeypatch.setenv("DJANGO_ENV", "production")
    monkeypatch.setenv("DJANGO_HSTS_SECONDS", "3600")
    monkeypatch.setenv("DJANGO_HSTS_PRELOAD", "true")
    monkeypatch.setenv("DJANGO_HSTS_INCLUDE_SUBDOMAINS", "true")
    with pytest.raises(ImproperlyConfigured):
        run_path(path)
    monkeypatch.setenv("DJANGO_HSTS_SECONDS", "31536000")
    monkeypatch.setenv("DJANGO_HSTS_INCLUDE_SUBDOMAINS", "false")
    with pytest.raises(ImproperlyConfigured):
        run_path(path)
    monkeypatch.setenv("DJANGO_HSTS_INCLUDE_SUBDOMAINS", "true")
    assert run_path(path)["SECURE_HSTS_PRELOAD"]
