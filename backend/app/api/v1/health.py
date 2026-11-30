"""Health check endpoint for application liveness."""

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.core.config import Settings, get_settings

router = APIRouter()


class HealthResponse(BaseModel):
    """Response payload for API liveness checks."""

    status: Literal["ok"] = "ok"
    service: str
    version: str
    environment: str
    api_prefix: str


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
