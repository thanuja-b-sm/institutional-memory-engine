"""Automated tests for FastAPI health endpoint and configuration validation."""

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings, get_settings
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


def test_settings_validation_rejects_invalid_values() -> None:
    """Invalid port or non-PostgreSQL DATABASE_URL raises ValidationError."""
    with pytest.raises(ValidationError):
        Settings(_env_file=None, app_port=70000)

    with pytest.raises(ValidationError):
        Settings(_env_file=None, database_url="sqlite:///local.db")
