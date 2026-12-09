"""Application configuration loaded and validated via Pydantic Settings."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, field_validator, model_validator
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
    trace_log_file: Path = REPO_ROOT / "logs" / "request-trace.log"

    database_url: SecretStr | None = None
    test_database_url: SecretStr | None = None

    login_rate_limit_pepper: SecretStr | None = None
    session_cookie_name: str = "ime_session"
    session_idle_hours: int = Field(default=12, ge=1)
    session_absolute_days: int = Field(default=7, ge=1)
    login_rate_limit_max_failures: int = Field(default=5, ge=1)
    login_rate_limit_window_minutes: int = Field(default=15, ge=1)

    max_upload_size_mb: int = Field(default=50, ge=1, le=50)
    evidence_storage: Literal["local", "s3"] = "local"
    evidence_directory: Path = REPO_ROOT / "data" / "evidence"
    evidence_s3_bucket: str | None = None
    retrieval_profile: Literal["keyword", "hybrid", "rerank"] = "keyword"
    retrieval_model_cache: Path = REPO_ROOT / "data" / "models"
    llm_provider: Literal["google", "openrouter"] = "google"
    gemini_api_key: SecretStr | None = None
    gemini_model: str = Field(default="gemini-3.8-flash", min_length=1, max_length=128)
    openrouter_api_key: SecretStr | None = None
    openrouter_model: str = Field(default="meta/muse-ember-1.1:free", min_length=1, max_length=128)
    openrouter_fallback_models: str = Field(default="", max_length=512)

    @field_validator("app_public_origin")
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

    @model_validator(mode="after")
    def _validate_production_security(self) -> "Settings":
        if self.evidence_storage == "s3" and not self.evidence_s3_bucket:
            raise ValueError("EVIDENCE_S3_BUCKET is required for S3 evidence storage.")
        if self.app_env == "production":
            if not self.app_public_origin.lower().startswith("https://"):
                raise ValueError("Production APP_PUBLIC_ORIGIN must use https://.")
            if self.login_rate_limit_pepper is None:
                raise ValueError(
                    "LOGIN_RATE_LIMIT_PEPPER must be configured in production."
                )
            pepper = self.login_rate_limit_pepper.get_secret_value().strip()
            if not pepper or pepper.startswith("CHANGE_ME"):
                raise ValueError(
                    "LOGIN_RATE_LIMIT_PEPPER must use a strong secret in production."
                )
        return self

    @property
    def cors_origins_list(self) -> list[str]:
        """Return normalized CORS origin URLs parsed from comma-separated config."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def trusted_origins(self) -> set[str]:
        """Exact origin allowlist for browser Origin validation on state changes."""
        origins = {self.app_public_origin.rstrip("/")}
        origins.update(origin.rstrip("/") for origin in self.cors_origins_list)
        return origins

    @property
    def session_cookie_secure(self) -> bool:
        """Enable Secure cookie attribute in HTTPS production; disabled in local HTTP."""
        return self.app_env == "production"


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
