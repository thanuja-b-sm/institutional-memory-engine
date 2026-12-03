"""Evidence search and grounded comparison routes."""

import httpx
from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import raise_http_for_service_error, require_csrf
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.schemas.base import CamelModel
from app.schemas.comparison import ComparisonRequest, ComparisonResponse
from app.services.comparison import bind_comparison, find_passages
from app.services.gemini_comparison import request_comparison
from app.services.auth_service import (
    READ_ROLES,
    WRITE_ROLES,
    AuthContext,
    authorize_organization_access,
)

router = APIRouter()


class AskMemoryDeferredRequest(CamelModel):
    """Optional Ask Memory payload accepted for authorization scoping before 501."""

    question: str | None = None
    organization_id: str | None = None


@router.post(
    "/memory/ask",
    status_code=status.HTTP_501_NOT_IMPLEMENTED,
    summary="Ask organizational memory (deferred to Phase 5)",
)
def ask_memory_deferred(
    payload: AskMemoryDeferredRequest | None = Body(default=None),
    organization_id: str | None = Query(default=None, alias="organizationId"),
    auth: AuthContext = Depends(require_csrf),
) -> None:
    """Protect deferred endpoint with session, Origin, CSRF, and org RBAC before 501."""
    try:
        authorize_organization_access(
            auth,
            requested_org_id=organization_id or (payload.organization_id if payload else None),
            allowed_roles=WRITE_ROLES,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)

    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Ask Memory AI reasoning is deferred to Phase 5 (Gemini integration).",
    )


@router.post("/memory/compare", response_model=ComparisonResponse)
def compare_records(
    payload: ComparisonRequest,
    auth: AuthContext = Depends(require_csrf),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ComparisonResponse:
    try:
        membership = authorize_organization_access(
            auth,
            requested_org_id=payload.organization_id,
            allowed_roles=WRITE_ROLES if payload.mode == "compare" else READ_ROLES,
        )
        passages = find_passages(
            db,
            organization_id=membership.organization_id,
            question=payload.question,
            source_ids=payload.source_ids,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)

    key = settings.gemini_api_key.get_secret_value().strip() if settings.gemini_api_key else ""
    can_compare = bool(key and not key.startswith("CHANGE_ME") and membership.role in WRITE_ROLES)
    if payload.mode == "find":
        return ComparisonResponse(outcome="passages", passages=passages, can_compare=can_compare)
    if not can_compare:
        raise HTTPException(status_code=503, detail="Gemini comparison is unavailable. You can still find passages.")
    if not passages:
        return ComparisonResponse(outcome="insufficient_evidence", passages=[], can_compare=True)

    # The result is materialized. Return the connection before waiting on a remote service.
    db.close()
    try:
        draft = request_comparison(key, settings.gemini_model, payload.question, passages)
        return bind_comparison(draft, passages)
    except httpx.TimeoutException as exc:
        raise HTTPException(status_code=504, detail="The comparison took too long. Try again.") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="Gemini couldn’t complete the comparison. Try again later.") from exc
    except (ValueError, AttributeError, TypeError) as exc:
        raise HTTPException(status_code=502, detail="The comparison didn’t return usable citations. Try again.") from exc
