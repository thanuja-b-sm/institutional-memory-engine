"""Deferred Ask Memory AI reasoning route."""

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status

from app.api.deps import raise_http_for_service_error, require_csrf
from app.schemas.base import CamelModel
from app.services.auth_service import (
    WRITE_ROLES,
    AuthContext,
    authorize_organization_access,
)

router = APIRouter()


class AskMemoryDeferredRequest(CamelModel):
    """Optional Ask Memory payload accepted for authorization scoping before 501."""

    question: str | None = None
    organization_id: str | None = None


@router.post(
    "/memory/ask",
    status_code=status.HTTP_501_NOT_IMPLEMENTED,
    summary="Ask organizational memory (deferred to Phase 5)",
)
def ask_memory_deferred(
    payload: AskMemoryDeferredRequest | None = Body(default=None),
    organization_id: str | None = Query(default=None, alias="organizationId"),
    auth: AuthContext = Depends(require_csrf),
) -> None:
    """Protect deferred endpoint with session, Origin, CSRF, and org RBAC before 501."""
    try:
        authorize_organization_access(
            auth,
            requested_org_id=organization_id or (payload.organization_id if payload else None),
            allowed_roles=WRITE_ROLES,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)

    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Ask Memory AI reasoning is deferred to Phase 5 (Gemini integration).",
    )
