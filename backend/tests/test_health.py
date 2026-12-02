"""Automated tests for FastAPI health endpoint and configuration validation."""

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import REPO_ROOT, Settings, get_settings
from app.main import create_application


def test_health_endpoint_without_credentials(monkeypatch: pytest.MonkeyPatch) -> None:
    """Health endpoint returns 200 OK even without GEMINI_API_KEY or DATABASE_URL."""
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    get_settings.cache_clear()

    settings = Settings(_env_file=None)
    client = TestClient(create_application(settings))

    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "Institutional Memory Engine API",
        "version": "0.1.0",
        "environment": "development",
        "api_prefix": "/api/v1",
    }


def test_root_metadata_and_cors_headers() -> None:
    """Root metadata returns service info and CORS allows the Vite dev origin."""
    settings = Settings(_env_file=None)
    client = TestClient(create_application(settings))

    response = client.get("/", headers={"Origin": "http://localhost:5173"})

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://localhost:5173"
    assert response.json()["health"] == "/api/v1/health"


def test_settings_defaults_and_cors_parsing() -> None:
    """Settings parse comma-separated CORS origins and retain configurable Gemini model."""
    settings = Settings(
        _env_file=None,
        cors_origins="http://localhost:5173, http://127.0.0.1:5173 ,",
    )

    assert settings.gemini_model == "gemini-3.8-flash"
    assert settings.cors_origins_list == [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]


def test_cors_explicit_methods_and_headers() -> None:
    """Preflight CORS restricts methods and headers to explicit allowlists."""
    settings = Settings(_env_file=None)
    client = TestClient(create_application(settings))

    preflight = client.options(
        "/api/v1/insights/INS-001",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "PATCH",
            "Access-Control-Request-Headers": "Content-Type, X-CSRF-Token",
        },
    )

    assert preflight.status_code == 200
    assert preflight.headers.get("access-control-allow-origin") == "http://localhost:5173"
    allowed_methods = {
        m.strip() for m in preflight.headers.get("access-control-allow-methods", "").split(",")
    }
    assert allowed_methods == {"GET", "POST", "PATCH", "DELETE", "OPTIONS"}
    allowed_headers = {
        h.strip().lower()
        for h in preflight.headers.get("access-control-allow-headers", "").split(",")
        if h.strip()
    }
    assert {"accept", "content-type", "x-csrf-token"}.issubset(allowed_headers)
    assert "*" not in allowed_headers
    assert "authorization" not in allowed_headers


def test_production_disables_openapi_and_docs() -> None:
    """APP_ENV=production disables /docs, /redoc, and /openapi.json."""
    settings = Settings(
        _env_file=None,
        app_env="production",
        app_public_origin="https://memory.example.com",
        login_rate_limit_pepper="test-production-pepper-not-real",
    )
    assert settings.session_cookie_secure is True
    client = TestClient(create_application(settings))

    assert client.get("/docs").status_code == 404
    assert client.get("/redoc").status_code == 404
    assert client.get("/openapi.json").status_code == 404


def test_resolved_upload_dir_is_anchored_to_repo_root(
    monkeypatch: pytest.MonkeyPatch, tmp_path
) -> None:
    """Relative upload_dir always resolves against REPO_ROOT regardless of CWD."""
    monkeypatch.chdir(tmp_path)
    settings = Settings(_env_file=None, upload_dir="data/uploads")

    assert settings.resolved_upload_dir == (REPO_ROOT / "data/uploads").resolve()


def test_settings_validation_rejects_invalid_values() -> None:
    """Invalid CORS wildcard, upload size, non-PostgreSQL URL, or insecure production config fails."""
    with pytest.raises(ValidationError):
        Settings(_env_file=None, cors_origins="*")

    with pytest.raises(ValidationError):
        Settings(_env_file=None, max_upload_size_mb=0)

    with pytest.raises(ValidationError):
        Settings(_env_file=None, database_url="sqlite:///local.db")

    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            app_env="production",
            app_public_origin="http://memory.example.com",
            login_rate_limit_pepper="test-production-pepper",
        )

    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            app_env="production",
            app_public_origin="https://memory.example.com",
        )
