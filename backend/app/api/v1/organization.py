"""Organization workspace API routes."""

from secrets import token_hex

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, raise_http_for_service_error, require_csrf
from app.core.database import get_db
from app.schemas.base import CamelModel
from app.schemas.memory import OrganizationSchema
from app.services.auth_service import AuthContext
from app.services.memory_repository import get_organization
from app.services.workspaces import create_workspace

router = APIRouter()


@router.get(
    "/organization",
    response_model=OrganizationSchema,
    summary="Get active organization workspace",
)
def read_organization(
    organization_id: str | None = Query(default=None, alias="organizationId"),
    organization_id_snake: str | None = Query(default=None, alias="organization_id"),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> OrganizationSchema:
    """Return an authorized organization workspace."""
    try:
        return get_organization(
            db,
            auth=auth,
            organization_id=organization_id or organization_id_snake,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)

class WorkspaceCreateRequest(CamelModel):
    name: str = Field(min_length=1, max_length=255)


@router.post("/organization", response_model=OrganizationSchema, status_code=201)
def add_workspace(
    payload: WorkspaceCreateRequest,
    auth: AuthContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> OrganizationSchema:
    if not any(membership.role in {"owner", "admin"} for membership in auth.memberships):
        raise HTTPException(status_code=403, detail="Only workspace owners and admins can create a workspace.")
    try:
        workspace_id = create_workspace(
            db, name=payload.name, slug=f"workspace-{token_hex(6)}", owner_email=auth.user.email
        )
    except ValueError as exc:
        raise_http_for_service_error(exc)
    return OrganizationSchema(id=workspace_id, name=payload.name.strip(), subtitle="")
