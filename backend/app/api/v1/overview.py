"""Workspace overview API routes."""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.memory import OverviewResponse
from app.services.memory_repository import NotFoundError, get_overview

router = APIRouter()


@router.get(
    "/overview",
    response_model=OverviewResponse,
    summary="Get workspace overview and computed statistics",
)
def read_overview(
    organization_id: str | None = Query(default=None, alias="organizationId"),
    organization_id_snake: str | None = Query(default=None, alias="organization_id"),
    db: Session = Depends(get_db),
) -> OverviewResponse:
    """Return full overview payload with real PostgreSQL counts."""
    try:
        return get_overview(db, organization_id or organization_id_snake)
    except NotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
