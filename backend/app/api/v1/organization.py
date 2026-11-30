"""Organization workspace API routes."""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.memory import OrganizationSchema
from app.services.memory_repository import NotFoundError, get_organization

router = APIRouter()


@router.get(
    "/organization",
    response_model=OrganizationSchema,
    summary="Get active organization workspace",
)
def read_organization(
    organization_id: str | None = Query(default=None, alias="organizationId"),
    organization_id_snake: str | None = Query(default=None, alias="organization_id"),
    db: Session = Depends(get_db),
) -> OrganizationSchema:
    """Return the requested organization (defaults to org-nexora)."""
    try:
        return get_organization(db, organization_id or organization_id_snake)
    except NotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
