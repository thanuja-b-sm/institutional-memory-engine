"""FastAPI application entrypoint for Institutional Memory Engine."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_router
from app.core.config import Settings, get_settings


def create_application(settings: Settings | None = None) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    resolved_settings = settings or get_settings()

    application = FastAPI(
        title=resolved_settings.app_name,
        version=resolved_settings.app_version,
        description="AI-powered Organizational Business Intelligence and Memory Layer",
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=resolved_settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.include_router(api_router, prefix=resolved_settings.api_v1_prefix)

    @application.get("/", tags=["metadata"], summary="Basic application metadata")
    def get_metadata() -> dict[str, str]:
        """Return basic service metadata and API endpoint references."""
        return {
            "service": resolved_settings.app_name,
            "version": resolved_settings.app_version,
            "api_prefix": resolved_settings.api_v1_prefix,
            "health": f"{resolved_settings.api_v1_prefix}/health",
            "docs": "/docs",
        }

    return application


app = create_application()
