"""Health and database readiness endpoints."""

from typing import Literal

from fastapi import APIRouter, Depends, Response, status
from pydantic import BaseModel

from app.core.config import Settings, get_settings
from app.core.database import check_database_connection
from app.schemas.base import CamelModel

router = APIRouter()


class HealthResponse(BaseModel):
    """Response payload for API liveness checks."""

    status: Literal["ok"] = "ok"
    service: str
    version: str
    environment: str
    api_prefix: str


class ReadinessResponse(CamelModel):
    """Response payload for PostgreSQL readiness checks."""

    status: Literal["ready", "not_ready"]
    database: Literal["connected", "unavailable"]
    detail: str | None = None


@router.get("/health", response_model=HealthResponse, summary="Check API liveness")
def get_health(settings: Settings = Depends(get_settings)) -> HealthResponse:
    """Verify FastAPI liveness without requiring database or Gemini credentials."""
    return HealthResponse(
        status="ok",
        service=settings.app_name,
        version=settings.app_version,
        environment=settings.app_env,
        api_prefix=settings.api_v1_prefix,
    )


@router.get(
    "/health/ready",
    response_model=ReadinessResponse,
    summary="Check PostgreSQL database readiness",
)
def get_readiness(
    response: Response,
    settings: Settings = Depends(get_settings),
) -> ReadinessResponse:
    """Verify live PostgreSQL connectivity without exposing database credentials."""
    if settings.database_url is None:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return ReadinessResponse(
            status="not_ready",
            database="unavailable",
            detail="DATABASE_URL is not configured.",
        )

    connected, error_detail = check_database_connection(
        settings.database_url.get_secret_value()
    )
    if not connected:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return ReadinessResponse(
            status="not_ready",
            database="unavailable",
            detail=error_detail,
        )
    return ReadinessResponse(
        status="ready",
        database="connected",
    )
