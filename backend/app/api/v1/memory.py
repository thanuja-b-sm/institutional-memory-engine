"""Evidence search routes."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import raise_http_for_service_error, require_csrf
from app.core.database import get_db
from app.schemas.evidence_search import EvidenceSearchRequest, EvidenceSearchResponse
from app.services.auth_service import READ_ROLES, AuthContext, authorize_organization_access
from app.services.evidence_search import find_passages

router = APIRouter()


@router.post("/memory/search", response_model=EvidenceSearchResponse)
def search_evidence(
    payload: EvidenceSearchRequest,
    auth: AuthContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> EvidenceSearchResponse:
    try:
        membership = authorize_organization_access(
            auth,
            requested_org_id=payload.organization_id,
            allowed_roles=READ_ROLES,
        )
        passages = find_passages(
            db,
            organization_id=membership.organization_id,
            question=payload.question,
            source_ids=payload.source_ids,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)

    return EvidenceSearchResponse(passages=passages)
