"""Workspace decision and incident endpoints."""

from contextlib import contextmanager
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, raise_http_for_service_error, require_csrf
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.schemas.decision import (
    DecisionArchive, DecisionCreate, DecisionDetail, DecisionFilters, DecisionSummary, IncidentDetail, IncidentSummary, IncidentWrite,
    MatchRequest, MatchResult, ReviewDraft, ReviewOpen, ReviewSubmit, ReviewView,
)
from app.services.auth_service import WRITE_ROLES, AuthContext, authorize_organization_access
from app.services import decision_workflow as records
from app.services.decision_matching import match_records

router = APIRouter(prefix="/workspaces/{organization_id}")
ReadAuth = Annotated[AuthContext, Depends(get_current_auth)]
WriteAuth = Annotated[AuthContext, Depends(require_csrf)]
Database = Annotated[Session, Depends(get_db)]
Offset = Annotated[int, Query(ge=0)]


@contextmanager
def workspace_scope(auth: AuthContext, organization_id: str, *, write: bool = False, headers: dict[str, str] | None = None):
    try:
        membership = (
            authorize_organization_access(auth, organization_id, allowed_roles=WRITE_ROLES)
            if write else authorize_organization_access(auth, organization_id)
        )
        yield membership.organization_id
    except records.ReviewConflict as exc:
        raise HTTPException(409, str(exc), headers=headers) from exc
    except Exception as exc:
        raise_http_for_service_error(exc, headers=headers)


@router.get("/decisions", response_model=list[DecisionSummary])
def read_decisions(organization_id: str, auth: ReadAuth, db: Database,
                   filters: Annotated[DecisionFilters, Query()]):
    with workspace_scope(auth, organization_id) as org:
        return records.list_decisions(db, org, filters.offset, filters)


@router.post("/decisions", status_code=201, response_model=DecisionDetail)
def create_decision(organization_id: str, payload: DecisionCreate, auth: WriteAuth, db: Database):
    with workspace_scope(auth, organization_id, write=True) as org:
        return records.create_decision(db, org, payload.title, payload.incident_id)


@router.get("/decisions/{decision_id}", response_model=DecisionDetail)
def decision_detail(organization_id: str, decision_id: str, auth: ReadAuth, db: Database):
    with workspace_scope(auth, organization_id) as org:
        return records.decision_detail(db, records.get_decision(db, org, decision_id, share=True))


@router.patch("/decisions/{decision_id}/archive", response_model=DecisionDetail)
def archive_decision(organization_id: str, decision_id: str, payload: DecisionArchive,
                     auth: WriteAuth, db: Database):
    with workspace_scope(auth, organization_id, write=True) as org:
        return records.set_archived(db, records.get_decision(db, org, decision_id, lock=True),
                                    payload.archived, auth.user)


@router.post("/decisions/{decision_id}/reviews", status_code=201, response_model=ReviewView)
def open_review(organization_id: str, decision_id: str, payload: ReviewOpen, auth: WriteAuth, db: Database):
    with workspace_scope(auth, organization_id, write=True) as org:
        return records.start_review(db, records.get_decision(db, org, decision_id, lock=True), payload.incident_id)


@router.put("/decisions/{decision_id}/reviews/{review_id}", response_model=ReviewView)
def save_review(organization_id: str, decision_id: str, review_id: str, payload: ReviewDraft,
                auth: WriteAuth, db: Database):
    with workspace_scope(auth, organization_id, write=True) as org:
        decision = records.get_decision(db, org, decision_id, lock=True)
        return records.write_review(db, decision, review_id, payload, auth.user)


@router.post("/decisions/{decision_id}/reviews/{review_id}/outcome", response_model=ReviewView)
def submit_review(organization_id: str, decision_id: str, review_id: str, payload: ReviewSubmit,
                  auth: WriteAuth, db: Database):
    with workspace_scope(auth, organization_id, write=True) as org:
        decision = records.get_decision(db, org, decision_id, lock=True)
        return records.write_review(db, decision, review_id, payload, auth.user)


@router.get("/incidents", response_model=list[IncidentSummary])
def read_incidents(organization_id: str, auth: ReadAuth, db: Database, offset: Offset = 0):
    with workspace_scope(auth, organization_id) as org:
        return records.list_incidents(db, org, offset)


@router.post("/incidents", status_code=201, response_model=IncidentDetail)
def log_incident(organization_id: str, payload: IncidentWrite, auth: WriteAuth, db: Database):
    with workspace_scope(auth, organization_id, write=True) as org:
        return records.create_incident(db, org, payload)


@router.get("/incidents/{incident_id}", response_model=IncidentDetail)
def incident_detail(organization_id: str, incident_id: str, auth: ReadAuth, db: Database):
    with workspace_scope(auth, organization_id) as org:
        return records.incident_detail(db, records.get_incident(db, org, incident_id))


@router.post("/memory/matches", response_model=MatchResult)
def matches(organization_id: str, payload: MatchRequest, auth: WriteAuth, db: Database,
            settings: Annotated[Settings, Depends(get_settings)]):
    with workspace_scope(auth, organization_id) as org:
        return match_records(db, org, payload, settings)
