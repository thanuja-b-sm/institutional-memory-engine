"""Authentication and session-management API endpoints (/api/v1/auth)."""

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, require_csrf, require_trusted_origin
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.schemas.auth import (
    AuthSessionResponse,
    LoginRequest,
    LogoutResponse,
    SessionListResponse,
)
from app.services.auth_service import (
    AuthContext,
    AuthenticationConfigurationError,
    InvalidCredentialsError,
    RateLimitExceededError,
    SessionNotFoundError,
    authenticate_and_create_session,
    list_user_sessions,
    revoke_all_user_sessions,
    revoke_current_session,
    revoke_session_by_id,
    serialize_auth_response,
)

router = APIRouter()


def _set_no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


def _set_session_cookie(
    response: Response,
    *,
    token: str,
    settings: Settings,
) -> None:
    response.set_cookie(
        key=settings.session_cookie_name,
        value=token,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
        path="/",
        max_age=settings.session_absolute_days * 24 * 60 * 60,
    )


def _clear_session_cookie(response: Response, *, settings: Settings) -> None:
    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
    )


@router.post(
    "/login",
    response_model=AuthSessionResponse,
    summary="Authenticate user credentials and issue HttpOnly session cookie",
)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    _: None = Depends(require_trusted_origin),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthSessionResponse:
    """Verify email/password, enforce PostgreSQL rate limits, and create opaque session."""
    _set_no_store(response)
    try:
        auth_ctx, raw_token = authenticate_and_create_session(
            db,
            email=payload.email,
            password=payload.password,
            settings=settings,
            user_agent=request.headers.get("user-agent"),
        )
    except RateLimitExceededError as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=str(exc),
            headers={
                "Cache-Control": "no-store",
                "Retry-After": str(exc.retry_after_seconds),
            },
        ) from exc
    except InvalidCredentialsError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
            headers={"Cache-Control": "no-store"},
        ) from exc
    except AuthenticationConfigurationError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc),
            headers={"Cache-Control": "no-store"},
        ) from exc

    _set_session_cookie(response, token=raw_token, settings=settings)
    return serialize_auth_response(auth_ctx)


@router.get(
    "/me",
    response_model=AuthSessionResponse,
    summary="Restore current authenticated user and stable derived CSRF token",
)
def get_me(
    response: Response,
    auth: AuthContext = Depends(get_current_auth),
) -> AuthSessionResponse:
    """Return authenticated user profile, memberships, and stable session-bound CSRF token."""
    _set_no_store(response)
    return serialize_auth_response(auth)


@router.post(
    "/logout",
    response_model=LogoutResponse,
    summary="Revoke the current session and clear session cookie",
)
def logout(
    response: Response,
    auth: AuthContext = Depends(require_csrf),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> LogoutResponse:
    """Immediately revoke current server session and clear HttpOnly cookie."""
    _set_no_store(response)
    revoked = revoke_current_session(db, auth)
    _clear_session_cookie(response, settings=settings)
    return LogoutResponse(revoked_count=revoked)


@router.get(
    "/sessions",
    response_model=SessionListResponse,
    summary="List active sessions for the current authenticated user",
)
def get_sessions(
    response: Response,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> SessionListResponse:
    """Return active non-expired sessions owned by the current user."""
    _set_no_store(response)
    return SessionListResponse(sessions=list_user_sessions(db, auth))


@router.delete(
    "/sessions/{session_id}",
    response_model=LogoutResponse,
    summary="Revoke a specific session belonging to the current user",
)
def delete_session(
    session_id: str,
    response: Response,
    auth: AuthContext = Depends(require_csrf),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> LogoutResponse:
    """Revoke one active session owned by the current user."""
    _set_no_store(response)
    try:
        revoked = revoke_session_by_id(db, auth, session_id)
    except SessionNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
            headers={"Cache-Control": "no-store"},
        ) from exc

    if session_id == auth.session.id:
        _clear_session_cookie(response, settings=settings)
    return LogoutResponse(revoked_count=revoked)


@router.post(
    "/logout-all",
    response_model=LogoutResponse,
    summary="Revoke all active sessions belonging to the current user",
)
def logout_all(
    response: Response,
    auth: AuthContext = Depends(require_csrf),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> LogoutResponse:
    """Revoke all active sessions owned by the current user and clear cookie."""
    _set_no_store(response)
    revoked = revoke_all_user_sessions(db, auth)
    _clear_session_cookie(response, settings=settings)
    return LogoutResponse(revoked_count=revoked)
