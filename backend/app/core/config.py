"""Application configuration loaded and validated via Pydantic Settings."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_ENV_FILE = REPO_ROOT / ".env"


class Settings(BaseSettings):
    """Typed application settings sourced from environment variables or root .env."""

    model_config = SettingsConfigDict(
        env_file=DEFAULT_ENV_FILE,
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = "Institutional Memory Engine API"
    app_version: str = "0.1.0"
    api_v1_prefix: str = "/api/v1"

    app_env: Literal["development", "staging", "production", "test"] = "development"
    cors_origins: str = "http://127.0.0.1:5173,http://localhost:5173"
    app_public_origin: str = "http://127.0.0.1:5173"

    database_url: SecretStr | None = None
    test_database_url: SecretStr | None = None

    gemini_api_key: SecretStr | None = None
    gemini_model: str = "gemini-3.8-flash"

    upload_dir: str = "data/uploads"
    max_upload_size_mb: int = Field(default=25, ge=1, le=500)

    @field_validator("gemini_model", "upload_dir", "app_public_origin")
    @classmethod
    def _validate_non_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Configuration value must not be empty.")
        return cleaned

    @field_validator("cors_origins")
    @classmethod
    def _validate_cors_origins(cls, value: str) -> str:
        origins = [origin.strip() for origin in value.split(",") if origin.strip()]
        if "*" in origins:
            raise ValueError("Wildcard '*' is not allowed in CORS_ORIGINS.")
        return ",".join(origins)

    @field_validator("database_url", "test_database_url")
    @classmethod
    def _validate_database_url(cls, value: SecretStr | None) -> SecretStr | None:
        if value is None:
            return None
        raw = value.get_secret_value().strip()
        if not raw:
            return None
        if not raw.startswith(("postgresql://", "postgresql+psycopg://")):
            raise ValueError(
                "DATABASE_URL must use a postgresql:// or postgresql+psycopg:// scheme."
            )
        return SecretStr(raw)

    @property
    def cors_origins_list(self) -> list[str]:
        """Return normalized CORS origin URLs parsed from comma-separated config."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def resolved_upload_dir(self) -> Path:
        """Resolve upload directory relative to REPO_ROOT rather than CWD."""
        candidate = Path(self.upload_dir)
        if candidate.is_absolute():
            return candidate
        return (REPO_ROOT / candidate).resolve()
        

@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
