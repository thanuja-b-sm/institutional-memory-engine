"""Source document listing and deferred upload routes."""

from fastapi import APIRouter, Depends, Form, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import (
    get_current_auth,
    raise_http_for_service_error,
    require_csrf,
)
from app.core.database import get_db
from app.schemas.memory import SourceSchema
from app.services.auth_service import (
    WRITE_ROLES,
    AuthContext,
    authorize_organization_access,
)
from app.services.memory_repository import list_sources

router = APIRouter()


@router.get(
    "/sources",
    response_model=list[SourceSchema],
    summary="List organizational source records",
)
def read_sources(
    status_filter: str | None = Query(default=None, alias="status"),
    department: str | None = Query(default=None),
    file_type: str | None = Query(default=None, alias="fileType"),
    file_type_snake: str | None = Query(default=None, alias="file_type"),
    organization_id: str | None = Query(default=None, alias="organizationId"),
    organization_id_snake: str | None = Query(default=None, alias="organization_id"),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> list[SourceSchema]:
    """Return source document records scoped to an authorized organization."""
    try:
        return list_sources(
            db,
            auth=auth,
            organization_id=organization_id or organization_id_snake,
            status=status_filter,
            department=department,
            file_type=file_type or file_type_snake,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.post(
    "/sources/upload",
    status_code=status.HTTP_501_NOT_IMPLEMENTED,
    summary="Upload source document (deferred to Phase 5)",
)
def upload_source_deferred(
    organization_id: str | None = Query(default=None, alias="organizationId"),
    organization_id_form: str | None = Form(default=None, alias="organizationId"),
    auth: AuthContext = Depends(require_csrf),
) -> None:
    """Protect deferred endpoint with session, Origin, CSRF, and org RBAC before 501."""
    try:
        authorize_organization_access(
            auth,
            requested_org_id=organization_id or organization_id_form,
            allowed_roles=WRITE_ROLES,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)

    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Document upload and Gemini extraction are deferred to Phase 5.",
    )
