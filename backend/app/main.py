"""FastAPI application entrypoint for Institutional Memory Engine."""

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_router
from app.core.config import Settings, get_settings
from app.core.request_trace import RequestTraceMiddleware, trace_lifespan, trace_response_headers
from app.services.evidence_formats import IntakeError

ALLOWED_CORS_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
ALLOWED_CORS_HEADERS = ["Content-Type", "Accept", "X-CSRF-Token"]


def create_application(settings: Settings | None = None) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    resolved_settings = settings or get_settings()
    is_production = resolved_settings.app_env == "production"

    application = FastAPI(
        title=resolved_settings.app_name,
        version=resolved_settings.app_version,
        description="Review decisions and their supporting documents.",
        docs_url=None if is_production else "/docs",
        redoc_url=None if is_production else "/redoc",
        openapi_url=None if is_production else "/openapi.json",
        lifespan=trace_lifespan(resolved_settings),
    )

    application.add_middleware(RequestTraceMiddleware, api_prefix=resolved_settings.api_v1_prefix)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=resolved_settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=ALLOWED_CORS_METHODS,
        allow_headers=ALLOWED_CORS_HEADERS,
        expose_headers=["X-Request-ID"],
    )

    @application.exception_handler(IntakeError)
    async def evidence_error(_request: Request, error: IntakeError) -> JSONResponse:
        headers = {"Retry-After": "5"} if error.code == "intake_busy" else None
        return JSONResponse({"detail": str(error), "code": error.code}, status_code=error.status, headers=headers)

    @application.exception_handler(500)
    async def internal_error(request: Request, _error: Exception) -> JSONResponse:
        return JSONResponse(
            {"detail": "The server could not complete the request."},
            status_code=500, headers=trace_response_headers(request),
        )

    application.include_router(api_router, prefix=resolved_settings.api_v1_prefix)

    @application.get("/", tags=["metadata"], summary="Basic application metadata")
    def get_metadata() -> dict[str, str]:
        """Return basic service metadata and API endpoint references."""
        payload = {
            "service": resolved_settings.app_name,
            "version": resolved_settings.app_version,
            "api_prefix": resolved_settings.api_v1_prefix,
            "health": f"{resolved_settings.api_v1_prefix}/health",
        }
        if not is_production:
            payload["docs"] = "/docs"
        return payload

    return application


app = create_application()
