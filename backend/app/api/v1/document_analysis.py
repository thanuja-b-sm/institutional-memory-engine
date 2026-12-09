"""Workspace-scoped AI document summary and finding draft routes."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, raise_http_for_service_error, require_csrf
from app.api.v1.review_assistance import provider_errors
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.schemas.memory import DocumentAnalysisSchema, DocumentFindingApprove, DocumentFindingDraftUpdate
from app.services.auth_service import AuthContext, WRITE_ROLES
from app.services.document_analysis import approve_draft, generate_analysis, get_latest_analysis, update_draft
from app.services.memory_repository import get_source_record, require_organization

router = APIRouter()


@router.get("/sources/{source_id}/analysis", response_model=DocumentAnalysisSchema | None)
def read_analysis(
    source_id: str,
    organization_id: str = Query(alias="organizationId"),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> DocumentAnalysisSchema | None:
    try:
        return get_latest_analysis(db, auth=auth, source_id=source_id, organization_id=organization_id)
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.post("/sources/{source_id}/analysis", response_model=DocumentAnalysisSchema)
def retry_analysis(
    source_id: str,
    organization_id: str = Query(alias="organizationId"),
    auth: AuthContext = Depends(require_csrf),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> DocumentAnalysisSchema:
    try:
        require_organization(db, auth=auth, organization_id=organization_id, allowed_roles=WRITE_ROLES)
        source = get_source_record(db, auth=auth, source_id=source_id, organization_id=organization_id)
        with provider_errors():
            return generate_analysis(db, source=source, settings=settings)
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.patch("/sources/{source_id}/analysis/{analysis_id}/findings/{finding_id}", response_model=DocumentAnalysisSchema)
def patch_draft(
    source_id: str,
    analysis_id: str,
    finding_id: str,
    payload: DocumentFindingDraftUpdate,
    organization_id: str = Query(alias="organizationId"),
    auth: AuthContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> DocumentAnalysisSchema:
    try:
        return update_draft(
            db, auth=auth, source_id=source_id, analysis_id=analysis_id, finding_id=finding_id,
            organization_id=organization_id, payload=payload,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.post("/sources/{source_id}/analysis/{analysis_id}/findings/{finding_id}/approve", response_model=DocumentAnalysisSchema)
def approve_finding(
    source_id: str,
    analysis_id: str,
    finding_id: str,
    payload: DocumentFindingApprove,
    organization_id: str = Query(alias="organizationId"),
    auth: AuthContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> DocumentAnalysisSchema:
    try:
        return approve_draft(
            db, auth=auth, source_id=source_id, analysis_id=analysis_id, finding_id=finding_id,
            organization_id=organization_id, payload=payload,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)
