"""Workspace-scoped Knowledge Map, historical incident comparison, and reassessment endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, raise_http_for_service_error, require_csrf
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.schemas.knowledge_map import (
    CauseHypothesisCreateRequest,
    CauseHypothesisReviewRequest,
    EdgeReviewRequest,
    IncidentAnalysisRequest,
    IncidentAnalysisSchema,
    IncidentKnowledgeDetailSchema,
    IncidentReassessmentCreateRequest,
    IncidentReassessmentSchema,
    KnowledgeEdgeSchema,
    KnowledgeExtractionResultSchema,
    KnowledgeGraphResponse,
    KnowledgeNodeKind,
    ManualEdgeCreateRequest,
)
from app.services.auth_service import WRITE_ROLES, AuthContext
from app.services.historical_comparison import analyze_incident_history
from app.services.knowledge_extraction import extract_workspace_knowledge
from app.services.knowledge_graph import get_knowledge_graph
from app.services.knowledge_review import (
    create_cause_hypothesis,
    create_manual_edge,
    get_incident_knowledge_detail,
    reassess_incident,
    review_cause_hypothesis,
    review_edge,
)
from app.services.memory_repository import require_organization

router = APIRouter(prefix="/workspaces/{organization_id}")
ReadAuth = Annotated[AuthContext, Depends(get_current_auth)]
WriteAuth = Annotated[AuthContext, Depends(require_csrf)]
Database = Annotated[Session, Depends(get_db)]


@router.get("/knowledge-map/graph", response_model=KnowledgeGraphResponse)
def read_knowledge_graph(
    organization_id: str,
    auth: ReadAuth,
    db: Database,
    focal_kind: KnowledgeNodeKind | None = Query(default=None, alias="focalKind"),
    focal_id: str | None = Query(default=None, alias="focalId", max_length=64),
    q: str = Query(default="", max_length=200),
    entity_types: list[str] | None = Query(default=None, alias="entityTypes"),
    relationship_types: list[str] | None = Query(default=None, alias="relationshipTypes"),
    review_statuses: list[str] | None = Query(default=None, alias="reviewStatuses"),
    include_passages: bool = Query(default=False, alias="includePassages"),
    limit: int = Query(default=60, ge=1, le=120),
) -> KnowledgeGraphResponse:
    try:
        return get_knowledge_graph(
            db,
            auth=auth,
            organization_id=organization_id,
            focal_kind=focal_kind,
            focal_id=focal_id,
            q=q,
            entity_types=entity_types,
            relationship_types=relationship_types,
            review_statuses=review_statuses,
            include_passages=include_passages,
            limit=limit,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.post("/knowledge-map/extract", response_model=KnowledgeExtractionResultSchema)
def extract_knowledge_entities(
    organization_id: str,
    auth: WriteAuth,
    db: Database,
    settings: Annotated[Settings, Depends(get_settings)],
) -> KnowledgeExtractionResultSchema:
    try:
        org = require_organization(
            db, auth=auth, organization_id=organization_id, allowed_roles=WRITE_ROLES
        )
        return extract_workspace_knowledge(db, organization_id=org.id, settings=settings)
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.get("/incidents/{incident_id}/knowledge", response_model=IncidentKnowledgeDetailSchema)
def read_incident_knowledge(
    organization_id: str,
    incident_id: str,
    auth: ReadAuth,
    db: Database,
) -> IncidentKnowledgeDetailSchema:
    try:
        return get_incident_knowledge_detail(
            db, auth=auth, organization_id=organization_id, incident_id=incident_id
        )
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.post("/incidents/{incident_id}/analyze", response_model=IncidentAnalysisSchema)
def run_incident_historical_analysis(
    organization_id: str,
    incident_id: str,
    payload: IncidentAnalysisRequest,
    auth: WriteAuth,
    db: Database,
    settings: Annotated[Settings, Depends(get_settings)],
) -> IncidentAnalysisSchema:
    try:
        org = require_organization(
            db, auth=auth, organization_id=organization_id, allowed_roles=WRITE_ROLES
        )
        return analyze_incident_history(
            db,
            organization_id=org.id,
            incident_id=incident_id,
            settings=settings,
            force=payload.force,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.post("/incidents/{incident_id}/reassessments", status_code=201, response_model=IncidentReassessmentSchema)
def create_incident_reassessment(
    organization_id: str,
    incident_id: str,
    payload: IncidentReassessmentCreateRequest,
    auth: WriteAuth,
    db: Database,
) -> IncidentReassessmentSchema:
    try:
        return reassess_incident(
            db,
            auth=auth,
            organization_id=organization_id,
            incident_id=incident_id,
            payload=payload,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.post("/knowledge-map/edges", status_code=201, response_model=KnowledgeEdgeSchema)
def create_knowledge_edge(
    organization_id: str,
    payload: ManualEdgeCreateRequest,
    auth: WriteAuth,
    db: Database,
) -> KnowledgeEdgeSchema:
    try:
        return create_manual_edge(
            db, auth=auth, organization_id=organization_id, payload=payload
        )
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.post("/knowledge-map/edges/{edge_id}/review", response_model=KnowledgeEdgeSchema)
def review_knowledge_edge(
    organization_id: str,
    edge_id: str,
    payload: EdgeReviewRequest,
    auth: WriteAuth,
    db: Database,
) -> KnowledgeEdgeSchema:
    try:
        return review_edge(
            db, auth=auth, organization_id=organization_id, edge_id=edge_id, payload=payload
        )
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.post("/knowledge-map/causes", status_code=201)
def create_knowledge_cause(
    organization_id: str,
    payload: CauseHypothesisCreateRequest,
    auth: WriteAuth,
    db: Database,
) -> dict:
    try:
        return create_cause_hypothesis(
            db, auth=auth, organization_id=organization_id, payload=payload
        )
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.post("/knowledge-map/causes/{cause_id}/review")
def review_knowledge_cause(
    organization_id: str,
    cause_id: str,
    payload: CauseHypothesisReviewRequest,
    auth: WriteAuth,
    db: Database,
) -> dict:
    try:
        return review_cause_hypothesis(
            db, auth=auth, organization_id=organization_id, cause_id=cause_id, payload=payload
        )
    except Exception as exc:
        raise_http_for_service_error(exc)
