"""Workspace summary API route."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, raise_http_for_service_error
from app.core.database import get_db
from app.schemas.memory import WorkspaceResponse
from app.services.auth_service import AuthContext
from app.services.memory_repository import get_workspace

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
