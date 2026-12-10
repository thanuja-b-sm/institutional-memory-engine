"""Workspace-scoped Organizational Timeline, Initiatives, Accountability, and Dependencies API."""

import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, raise_http_for_service_error, require_csrf
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.schemas.timeline import (
    InitiativeCreateRequest,
    InitiativeSchema,
    InitiativeUpdateRequest,
    SummaryFilter,
    TimelineAssignmentReplaceRequest,
    TimelineDependencyCreateRequest,
    TimelineDependencySchema,
    TimelineEntrySchema,
    TimelineExtractionRequest,
    TimelineExtractionResultSchema,
    TimelineFeedResponse,
    TimelineItemCreateRequest,
    TimelineItemUpdateRequest,
    TimelineSuggestionReviewRequest,
)
from app.services.auth_service import WRITE_ROLES, AuthContext
from app.services.gemini_comparison import ComparisonError
from app.services import timeline_extraction, timeline_service
from app.services.memory_repository import require_organization

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/workspaces/{organization_id}")
ReadAuth = Annotated[AuthContext, Depends(get_current_auth)]
WriteAuth = Annotated[AuthContext, Depends(require_csrf)]
Database = Annotated[Session, Depends(get_db)]


@router.get("/timeline", response_model=TimelineFeedResponse)
def read_timeline_feed(
    organization_id: str,
    auth: ReadAuth,
    db: Database,
    side: str = Query(default="all", max_length=16),
    entry_kind: str = Query(default="", alias="entryKind", max_length=24),
    summary_filter: SummaryFilter = Query(default="all", alias="summaryFilter"),
    initiative_id: str = Query(default="", alias="initiativeId", max_length=64),
    status: str = Query(default="", max_length=24),
    priority: str = Query(default="", max_length=16),
    activity_type: str = Query(default="", alias="activityType", max_length=64),
    team: str = Query(default="", max_length=120),
    owner_user_id: str = Query(default="", alias="ownerUserId", max_length=64),
    incident_id: str = Query(default="", alias="incidentId", max_length=64),
    decision_id: str = Query(default="", alias="decisionId", max_length=64),
    q: str = Query(default="", max_length=200),
    start_date: str | None = Query(default=None, alias="startDate", max_length=40),
    end_date: str | None = Query(default=None, alias="endDate", max_length=40),
    limit: int = Query(default=120, ge=1, le=300),
) -> TimelineFeedResponse:
    try:
        return timeline_service.list_timeline_feed(
            db,
            auth=auth,
            organization_id=organization_id,
            side=side,
            entry_kind=entry_kind,
            summary_filter=summary_filter,
            initiative_id=initiative_id,
            status=status,
            priority=priority,
            activity_type=activity_type,
            team=team,
            owner_user_id=owner_user_id,
            incident_id=incident_id,
            decision_id=decision_id,
            q=q,
            start_date=start_date,
            end_date=end_date,
            limit=limit,
        )
    except Exception as exc:
        logger.exception("Failed to load organizational timeline for workspace %s", organization_id)
        raise_http_for_service_error(exc)


@router.post("/timeline/initiatives", status_code=201, response_model=InitiativeSchema)
def create_initiative(
    organization_id: str,
    payload: InitiativeCreateRequest,
    auth: WriteAuth,
    db: Database,
) -> InitiativeSchema:
    try:
        return timeline_service.create_initiative(db, auth=auth, organization_id=organization_id, payload=payload)
    except Exception as exc:
        logger.exception("Failed to load organizational timeline for workspace %s", organization_id)
        raise_http_for_service_error(exc)


@router.get("/timeline/initiatives/{initiative_id}", response_model=InitiativeSchema)
def read_initiative(
    organization_id: str,
    initiative_id: str,
    auth: ReadAuth,
    db: Database,
) -> InitiativeSchema:
    try:
        return timeline_service.get_initiative(db, auth=auth, organization_id=organization_id, initiative_id=initiative_id)
    except Exception as exc:
        logger.exception("Failed to load organizational timeline for workspace %s", organization_id)
        raise_http_for_service_error(exc)


@router.patch("/timeline/initiatives/{initiative_id}", response_model=InitiativeSchema)
def update_initiative(
    organization_id: str,
    initiative_id: str,
    payload: InitiativeUpdateRequest,
    auth: WriteAuth,
    db: Database,
) -> InitiativeSchema:
    try:
        return timeline_service.update_initiative(
            db,
            auth=auth,
            organization_id=organization_id,
            initiative_id=initiative_id,
            payload=payload,
        )
    except Exception as exc:
        logger.exception("Failed to load organizational timeline for workspace %s", organization_id)
        raise_http_for_service_error(exc)


@router.post("/timeline/items", status_code=201, response_model=TimelineEntrySchema)
def create_timeline_item(
    organization_id: str,
    payload: TimelineItemCreateRequest,
    auth: WriteAuth,
    db: Database,
) -> TimelineEntrySchema:
    try:
        return timeline_service.create_timeline_item(db, auth=auth, organization_id=organization_id, payload=payload)
    except Exception as exc:
        logger.exception("Failed to load organizational timeline for workspace %s", organization_id)
        raise_http_for_service_error(exc)


@router.get("/timeline/items/{item_id}", response_model=TimelineEntrySchema)
def read_timeline_item(
    organization_id: str,
    item_id: str,
    auth: ReadAuth,
    db: Database,
) -> TimelineEntrySchema:
    try:
        return timeline_service.get_timeline_item(db, auth=auth, organization_id=organization_id, item_id=item_id)
    except Exception as exc:
        logger.exception("Failed to load organizational timeline for workspace %s", organization_id)
        raise_http_for_service_error(exc)


@router.patch("/timeline/items/{item_id}", response_model=TimelineEntrySchema)
def update_timeline_item(
    organization_id: str,
    item_id: str,
    payload: TimelineItemUpdateRequest,
    auth: WriteAuth,
    db: Database,
) -> TimelineEntrySchema:
    try:
        return timeline_service.update_timeline_item(
            db,
            auth=auth,
            organization_id=organization_id,
            item_id=item_id,
            payload=payload,
        )
    except Exception as exc:
        logger.exception("Failed to load organizational timeline for workspace %s", organization_id)
        raise_http_for_service_error(exc)


@router.post("/timeline/items/{item_id}/review", response_model=TimelineEntrySchema)
def review_timeline_suggestion(
    organization_id: str,
    item_id: str,
    payload: TimelineSuggestionReviewRequest,
    auth: WriteAuth,
    db: Database,
) -> TimelineEntrySchema:
    try:
        return timeline_service.review_timeline_suggestion(
            db,
            auth=auth,
            organization_id=organization_id,
            item_id=item_id,
            payload=payload,
        )
    except Exception as exc:
        logger.exception("Failed to load organizational timeline for workspace %s", organization_id)
        raise_http_for_service_error(exc)


@router.post("/timeline/items/{item_id}/assignments", response_model=TimelineEntrySchema)
def replace_timeline_assignment(
    organization_id: str,
    item_id: str,
    payload: TimelineAssignmentReplaceRequest,
    auth: WriteAuth,
    db: Database,
) -> TimelineEntrySchema:
    try:
        return timeline_service.replace_assignment(
            db,
            auth=auth,
            organization_id=organization_id,
            item_id=item_id,
            payload=payload,
        )
    except Exception as exc:
        logger.exception("Failed to load organizational timeline for workspace %s", organization_id)
        raise_http_for_service_error(exc)


@router.post("/timeline/items/{item_id}/dependencies", status_code=201, response_model=TimelineDependencySchema)
def add_timeline_dependency(
    organization_id: str,
    item_id: str,
    payload: TimelineDependencyCreateRequest,
    auth: WriteAuth,
    db: Database,
) -> TimelineDependencySchema:
    try:
        return timeline_service.add_dependency(
            db,
            auth=auth,
            organization_id=organization_id,
            item_id=item_id,
            payload=payload,
        )
    except Exception as exc:
        logger.exception("Failed to load organizational timeline for workspace %s", organization_id)
        raise_http_for_service_error(exc)


@router.delete("/timeline/dependencies/{dependency_id}", status_code=204)
def remove_timeline_dependency(
    organization_id: str,
    dependency_id: str,
    auth: WriteAuth,
    db: Database,
) -> None:
    try:
        timeline_service.remove_dependency(db, auth=auth, organization_id=organization_id, dependency_id=dependency_id)
    except Exception as exc:
        logger.exception("Failed to load organizational timeline for workspace %s", organization_id)
        raise_http_for_service_error(exc)


@router.post("/timeline/extract", response_model=TimelineExtractionResultSchema)
def extract_timeline(
    organization_id: str,
    payload: TimelineExtractionRequest,
    auth: WriteAuth,
    db: Database,
    settings: Annotated[Settings, Depends(get_settings)],
) -> TimelineExtractionResultSchema:
    try:
        org = require_organization(db, auth=auth, organization_id=organization_id, allowed_roles=WRITE_ROLES)
        return timeline_extraction.extract_timeline_suggestions(
            db,
            auth=auth,
            organization_id=org.id,
            payload=payload,
            settings=settings,
        )
    except ComparisonError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.message) from exc
    except Exception as exc:
        logger.exception("Failed to load organizational timeline for workspace %s", organization_id)
        raise_http_for_service_error(exc)
