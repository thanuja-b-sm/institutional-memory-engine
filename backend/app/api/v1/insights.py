"""Memory insights and drift review API routes."""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.memory import InsightSchema, InsightStatusUpdateRequest
from app.services.memory_repository import (
    InvalidStateTransitionError,
    NotFoundError,
    list_insights,
    update_insight_status,
)

router = APIRouter()


@router.get(
    "/insights",
    response_model=list[InsightSchema],
    summary="List memory insights and assumption drift alerts",
)
def read_insights(
    status_filter: str | None = Query(default=None, alias="status"),
    organization_id: str | None = Query(default=None, alias="organizationId"),
    organization_id_snake: str | None = Query(default=None, alias="organization_id"),
    db: Session = Depends(get_db),
) -> list[InsightSchema]:
    """Return memory insights scoped to the organization."""
    try:
        return list_insights(
            db,
            organization_id=organization_id or organization_id_snake,
            status=status_filter,
        )
    except NotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc


@router.patch(
    "/insights/{insight_id}",
    response_model=InsightSchema,
    summary="Update memory insight review status",
)
def patch_insight_status(
    insight_id: str,
    payload: InsightStatusUpdateRequest,
    organization_id: str | None = Query(default=None, alias="organizationId"),
    organization_id_snake: str | None = Query(default=None, alias="organization_id"),
    db: Session = Depends(get_db),
) -> InsightSchema:
    """Persist review status transition for a memory insight in PostgreSQL."""
    try:
        return update_insight_status(
            db,
            insight_id=insight_id,
            payload=payload,
            organization_id=organization_id or organization_id_snake,
        )
    except NotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc
    except InvalidStateTransitionError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
