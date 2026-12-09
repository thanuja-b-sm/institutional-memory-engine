"""Workspace policy and short-lived Gemini review requests."""

from contextlib import contextmanager
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response

from app.api.v1.decisions import Database, ReadAuth, WriteAuth, workspace_scope
from app.core.config import Settings, get_settings
from app.core.request_trace import trace
from app.schemas.review_assistance import (
    ComparisonResult, GenerateRequest, Preview, PreviewRequest, ProviderChange, ReviewProvider,
)
from app.services import review_assistance as assistance
from app.services.gemini_comparison import ComparisonError

router = APIRouter(prefix="/workspaces/{organization_id}")
Configuration = Annotated[Settings, Depends(get_settings)]


@contextmanager
def provider_errors():
    try:
        yield
    except ComparisonError as exc:
        trace("provider_operation_rejected", warning=True, status=exc.status, code=exc.code)
        raise HTTPException(exc.status, exc.message, headers={"Cache-Control": "no-store"}) from exc


@router.get("/review-provider", response_model=ReviewProvider)
def review_provider(organization_id: str, auth: ReadAuth, db: Database, settings: Configuration):
    with workspace_scope(auth, organization_id) as org:
        return assistance.provider_status(assistance.get_organization(db, org), settings)


@router.put("/review-provider", response_model=ReviewProvider)
def set_review_provider(organization_id: str, payload: ProviderChange, auth: WriteAuth,
                        db: Database, settings: Configuration):
    with workspace_scope(auth, organization_id, write=True) as org:
        return assistance.change_provider(db, org, auth.user.id, payload, settings)


@router.post("/decisions/{decision_id}/reviews/{review_id}/assistance/preview", response_model=Preview)
def preview_comparison(organization_id: str, decision_id: str, review_id: str, payload: PreviewRequest,
                       response: Response, auth: WriteAuth, db: Database, settings: Configuration):
    response.headers["Cache-Control"] = "no-store"
    with workspace_scope(auth, organization_id, write=True) as org, provider_errors():
        return assistance.create_preview(db, org, auth.user.id, decision_id, review_id, payload.passage_ids, settings)


@router.post("/decisions/{decision_id}/reviews/{review_id}/assistance/generate", response_model=ComparisonResult)
def generate_comparison(organization_id: str, decision_id: str, review_id: str, payload: GenerateRequest,
                        response: Response, auth: WriteAuth, db: Database, settings: Configuration):
    response.headers["Cache-Control"] = "no-store"
    with workspace_scope(auth, organization_id, write=True) as org, provider_errors():
        return assistance.generate(db, org, auth.user.id, decision_id, review_id, payload.request_id, settings)
