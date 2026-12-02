"""Organization workspace API routes."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, raise_http_for_service_error
from app.core.database import get_db
from app.schemas.memory import OrganizationSchema
from app.services.auth_service import AuthContext
from app.services.memory_repository import get_organization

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
