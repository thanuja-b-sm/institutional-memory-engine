"""Workspace overview API routes."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, raise_http_for_service_error
from app.core.database import get_db
from app.schemas.memory import OverviewResponse, WorkspaceResponse
from app.services.auth_service import AuthContext
from app.services.memory_repository import get_overview, get_workspace

router = APIRouter()


@router.get("/workspace", response_model=WorkspaceResponse)
def read_workspace(
    organization_id: str | None = Query(default=None, alias="organizationId"),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> WorkspaceResponse:
    try:
        return get_workspace(db, auth=auth, organization_id=organization_id)
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.get(
    "/overview",
    response_model=OverviewResponse,
    summary="Get workspace overview and computed statistics",
)
def read_overview(
    organization_id: str | None = Query(default=None, alias="organizationId"),
    organization_id_snake: str | None = Query(default=None, alias="organization_id"),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> OverviewResponse:
    """Return full overview payload scoped to an authorized organization."""
    try:
        return get_overview(
            db,
            auth=auth,
            organization_id=organization_id or organization_id_snake,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)
