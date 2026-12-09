"""Workspace-scoped Ask Memory and provider approval endpoints."""

from fastapi import APIRouter, Response

from app.api.v1.decisions import Database, ReadAuth, WriteAuth, workspace_scope
from app.api.v1.review_assistance import Configuration, provider_errors
from app.schemas.ask_memory import AskAnswer, AskGenerate, AskMatches, AskPreview, AskPreviewRequest, AskSearch
from app.schemas.review_assistance import ProviderChange, ReviewProvider
from app.services import ask_memory as ask
from app.services.review_assistance import get_organization

router = APIRouter(prefix="/workspaces/{organization_id}/memory/ask")
NO_STORE = {"Cache-Control": "no-store"}


@router.get("/provider", response_model=ReviewProvider)
def provider(organization_id: str, auth: ReadAuth, db: Database, settings: Configuration):
    with workspace_scope(auth, organization_id) as org:
        return ask.provider_status(get_organization(db, org), settings)


@router.put("/provider", response_model=ReviewProvider)
def change_provider(organization_id: str, payload: ProviderChange, auth: WriteAuth,
                    db: Database, settings: Configuration):
    with workspace_scope(auth, organization_id, write=True) as org:
        return ask.change_provider(db, org, auth.user.id, payload, settings)


@router.post("/search", response_model=AskMatches)
def search(organization_id: str, payload: AskSearch, response: Response, auth: WriteAuth,
           db: Database, settings: Configuration):
    response.headers.update(NO_STORE)
    with workspace_scope(auth, organization_id, headers=NO_STORE) as org:
        return ask.search(db, org, payload, settings)


@router.post("/preview", response_model=AskPreview)
def preview(organization_id: str, payload: AskPreviewRequest, response: Response, auth: WriteAuth,
            db: Database, settings: Configuration):
    response.headers.update(NO_STORE)
    with workspace_scope(auth, organization_id, write=True, headers=NO_STORE) as org, provider_errors():
        return ask.preview(db, org, auth.user.id, payload.question, payload.evidence, settings)


@router.post("/generate", response_model=AskAnswer)
def generate(organization_id: str, payload: AskGenerate, response: Response, auth: WriteAuth,
             db: Database, settings: Configuration):
    response.headers.update(NO_STORE)
    with workspace_scope(auth, organization_id, write=True, headers=NO_STORE) as org, provider_errors():
        return ask.generate(db, org, auth.user.id, payload.request_id, payload.question, settings)
