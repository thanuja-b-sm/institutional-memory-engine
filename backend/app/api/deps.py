"""FastAPI dependencies for session authentication, Origin validation, and CSRF checks."""

from typing import NoReturn

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.services.auth_service import (
    AmbiguousOrganizationError,
    AuthContext,
    AuthorizationError,
    InvalidSessionError,
    validate_and_refresh_session,
    verify_submitted_csrf_token,
)


def require_trusted_origin(
    request: Request,
    settings: Settings = Depends(get_settings),
) -> None:
    """Validate exact browser Origin header on state-changing requests (including login)."""
    origin = request.headers.get("origin")
    if not origin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Missing Origin header.",
        )

    normalized_origin = origin.strip().rstrip("/")
    if normalized_origin not in settings.trusted_origins:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Untrusted Origin header.",
        )


def get_current_auth(
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthContext:
    """Resolve and validate the server-managed session from the HttpOnly cookie."""
    raw_token = request.cookies.get(settings.session_cookie_name)
    try:
        return validate_and_refresh_session(
            db,
            raw_session_token=raw_token,
            settings=settings,
        )
    except InvalidSessionError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
            headers={"Cache-Control": "no-store"},
        ) from exc


def require_csrf(
    request: Request,
    auth: AuthContext = Depends(get_current_auth),
    _: None = Depends(require_trusted_origin),
) -> AuthContext:
    """Enforce trusted Origin + constant-time session-bound X-CSRF-Token on mutations."""
    submitted_csrf = request.headers.get("x-csrf-token")
    if not verify_submitted_csrf_token(auth, submitted_csrf):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid or missing CSRF token.",
        )
    return auth


def raise_http_for_service_error(exc: Exception, *, headers: dict[str, str] | None = None) -> NoReturn:
    """Translate domain authorization, ambiguity, validation, and lookup errors consistently."""
    if isinstance(exc, AuthorizationError):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(exc),
            headers=headers,
        ) from exc
    if isinstance(exc, (AmbiguousOrganizationError, ValueError)):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
            headers=headers,
        ) from exc
    if isinstance(exc, LookupError):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
            headers=headers,
        ) from exc
    raise exc
