"""Organizational timeline API routes."""

from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, raise_http_for_service_error
from app.core.database import get_db
from app.schemas.memory import EventSchema
from app.services.auth_service import AuthContext
from app.services.memory_repository import list_timeline_events

router = APIRouter()


@router.get(
    "/timeline",
    response_model=list[EventSchema],
    summary="List chronological organizational timeline events",
)
def read_timeline(
    department: str | None = Query(default=None),
    event_type: str | None = Query(default=None, alias="eventType"),
    category: str | None = Query(default=None),
    search: str | None = Query(default=None),
    q: str | None = Query(default=None),
    start_date: datetime | None = Query(default=None, alias="startDate"),
    start_date_snake: datetime | None = Query(default=None, alias="start_date"),
    end_date: datetime | None = Query(default=None, alias="endDate"),
    end_date_snake: datetime | None = Query(default=None, alias="end_date"),
    organization_id: str | None = Query(default=None, alias="organizationId"),
    organization_id_snake: str | None = Query(default=None, alias="organization_id"),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> list[EventSchema]:
    """Return timeline events scoped to an authorized organization."""
    try:
        return list_timeline_events(
            db,
            auth=auth,
            organization_id=organization_id or organization_id_snake,
            department=department,
            event_type=event_type or category,
            search=search or q,
            start_date=start_date or start_date_snake,
            end_date=end_date or end_date_snake,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)
