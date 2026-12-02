"""Memory insights and drift review API routes."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import (
    get_current_auth,
    raise_http_for_service_error,
    require_csrf,
)
from app.core.database import get_db
from app.schemas.memory import InsightSchema, InsightStatusUpdateRequest
from app.services.auth_service import AuthContext
from app.services.memory_repository import list_insights, update_insight_status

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
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> list[InsightSchema]:
    """Return memory insights scoped to an authorized organization."""
    try:
        return list_insights(
            db,
            auth=auth,
            organization_id=organization_id or organization_id_snake,
            status=status_filter,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)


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
    auth: AuthContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> InsightSchema:
    """Persist review status transition (owner/admin/member only, CSRF + Origin protected)."""
    try:
        return update_insight_status(
            db,
            insight_id=insight_id,
            payload=payload,
            auth=auth,
            organization_id=organization_id or organization_id_snake,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)
