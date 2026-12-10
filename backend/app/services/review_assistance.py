"""Authorize, preview, and dispatch a single external comparison."""

from datetime import datetime, timedelta
from hashlib import sha256
from json import dumps
from uuid import uuid4

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.request_trace import trace
from app.models import (
    AskApproval, DecisionVersion, DocumentAnalysis, IncidentAnalysis, Organization, OrganizationMembership,
    ReviewAssistance, Source, SourceChunk, User,
)
from app.models.base import utc_now
from app.schemas.review_assistance import ComparisonContext, ComparisonResult, Preview, PreviewPassage, ProviderChange, ReviewProvider
from app.services.auth_service import AuthorizationError, WRITE_ROLES
from app.services.decision_workflow import ReviewConflict, get_decision, open_review
from app.services.gemini_comparison import ComparisonError, call_gemini
from app.services.memory_repository import NotFoundError, lock_available_passages, serialize_passage

PREVIEW_LIFETIME = timedelta(minutes=10)
USAGE_WINDOW = timedelta(minutes=1)
WORKSPACE_LIMIT = 5
MAX_EXCERPT = 2000


def provider_configured(settings: Settings) -> bool:
    key = settings.openrouter_api_key if settings.llm_provider == "openrouter" else settings.gemini_api_key
    return bool(key and key.get_secret_value().strip())


def generation_model(settings: Settings) -> str:
    return settings.openrouter_model if settings.llm_provider == "openrouter" else settings.gemini_model


def generation_payload_digest(settings: Settings, payload: str) -> str:
    fallback = settings.openrouter_fallback_models if settings.llm_provider == "openrouter" else ""
    return sha256(dumps([settings.llm_provider, generation_model(settings), fallback, payload]).encode()).hexdigest()


def get_organization(db: Session, org: str, *, lock: bool = False) -> Organization:
    query = select(Organization).where(Organization.id == org).execution_options(populate_existing=True)
    row = db.scalar(query.with_for_update() if lock else query)
    if row is None:
        raise NotFoundError("Workspace unavailable.")
    return row


def provider_status(row: Organization, settings: Settings) -> ReviewProvider:
    return ReviewProvider(provider=settings.llm_provider, configured=provider_configured(settings),
                          enabled=row.gemini_approved_at is not None, approved_at=row.gemini_approved_at)


def change_provider(db: Session, org: str, actor: str, payload: ProviderChange, settings: Settings) -> ReviewProvider:
    row = get_organization(db, org, lock=True)
    require_current_role(db, org, actor, frozenset({"owner", "admin"}))
    if payload.enabled and not payload.terms_confirmed:
        raise ValueError("Confirm that this workspace is approved to send selected excerpts to the configured AI provider.")
    row.gemini_approved_at = utc_now() if payload.enabled else None
    row.gemini_approved_by = actor if payload.enabled else None
    db.commit()
    return provider_status(row, settings)


def require_current_role(db: Session, org: str, actor: str, roles: frozenset[str] = WRITE_ROLES) -> None:
    allowed = db.scalar(select(OrganizationMembership.id).join(User, User.id == OrganizationMembership.user_id)
                        .where(OrganizationMembership.organization_id == org, User.id == actor,
                               User.is_active.is_(True), OrganizationMembership.role.in_(roles)))
    if not allowed:
        raise AuthorizationError("Access denied for this workspace operation.")


def _require_provider(row: Organization, settings: Settings) -> None:
    if row.gemini_approved_at is None:
        raise AuthorizationError("AI review assistance is disabled for this workspace.")
    if not provider_configured(settings):
        raise ComparisonError(503, "The AI provider has no server-side API key. Continue with manual review.", "provider_unconfigured")


def _current_version(db: Session, org: str, decision_id: str, review_id: str) -> DecisionVersion:
    decision = get_decision(db, org, decision_id, lock=True)
    review = open_review(db, decision)
    if review is None or review.id != review_id or not decision.active_version_id:
        raise ReviewConflict("Gemini comparison requires an open review of an approved decision.")
    if decision.active_version_id != review.base_version_id:
        raise ReviewConflict("The active decision changed. Reload the review.")
    return db.get(DecisionVersion, decision.active_version_id)


def _build_preview(db: Session, request: ReviewAssistance, version: DecisionVersion) -> Preview:
    chunks = {passage.id: passage for passage in lock_available_passages(
        db, request.organization_id, set(request.passage_ids),
    )}
    if chunks.keys() != set(request.passage_ids):
        raise ReviewConflict("The selected evidence changed. Choose current passages and preview again.")
    sources = {row.id: row for row in db.scalars(
        select(Source).where(Source.organization_id == request.organization_id,
                             Source.id.in_({chunk.source_id for chunk in chunks.values()}))
    )}
    passages = []
    for index, passage_id in enumerate(request.passage_ids, start=1):
        chunk = chunks[passage_id]
        passages.append(PreviewPassage(
            label=f"P{index}", excerpt=chunk.content[:MAX_EXCERPT],
            reference=serialize_passage(sources[chunk.source_id], chunk),
        ))
    return Preview(request_id=request.id, model=request.model, expires_at=request.expires_at,
                   context=ComparisonContext.model_validate(version.fields), passages=passages)


def _outgoing(preview: Preview) -> str:
    return dumps({
        "decision": preview.context.model_dump(),
        "passages": [{"label": passage.label, "excerpt": passage.excerpt} for passage in preview.passages],
    }, sort_keys=True, ensure_ascii=False)


def create_preview(db: Session, org: str, actor: str, decision_id: str, review_id: str,
                   passage_ids: list[int], settings: Settings) -> Preview:
    workspace = get_organization(db, org, lock=True)
    require_current_role(db, org, actor)
    _require_provider(workspace, settings)
    version = _current_version(db, org, decision_id, review_id)
    now = utc_now()
    db.execute(delete(ReviewAssistance).where(ReviewAssistance.organization_id == org,
                                           ReviewAssistance.expires_at < now - timedelta(days=1)))
    db.execute(delete(ReviewAssistance).where(ReviewAssistance.organization_id == org,
                                           ReviewAssistance.review_id == review_id, ReviewAssistance.actor_id == actor,
                                           ReviewAssistance.used_at.is_(None)))
    request = ReviewAssistance(
        id=str(uuid4()), organization_id=org, actor_id=actor, review_id=review_id, version_id=version.id,
        passage_ids=passage_ids, model=generation_model(settings), consent_at=workspace.gemini_approved_at,
        expires_at=now + PREVIEW_LIFETIME,
    )
    preview = _build_preview(db, request, version)
    request.payload_digest = generation_payload_digest(settings, _outgoing(preview))
    db.add(request)
    db.commit()
    trace("comparison_preview_created", organization_id=org, preview_id=request.id, excerpts=len(preview.passages))
    return preview


def enforce_provider_budget(db: Session, org: str, now: datetime) -> None:
    # Callers hold the organization lock until consumption commits.
    cutoff = now - USAGE_WINDOW
    usage = sum(db.scalar(select(func.count()).select_from(table).where(
        table.organization_id == org, table.used_at > cutoff,
    )) for table in (ReviewAssistance, AskApproval))
    usage += db.scalar(select(func.count()).select_from(DocumentAnalysis).where(
        DocumentAnalysis.organization_id == org, DocumentAnalysis.started_at > cutoff,
    ))
    usage += db.scalar(select(func.count()).select_from(IncidentAnalysis).where(
        IncidentAnalysis.organization_id == org, IncidentAnalysis.started_at > cutoff,
    ))
    if usage >= WORKSPACE_LIMIT:
        trace("workspace_provider_budget_exhausted", warning=True, organization_id=org, usage=usage, limit=WORKSPACE_LIMIT)
        raise ComparisonError(429, "This workspace reached its AI request limit. Try again in a minute.", "workspace_rate_limit")


def generate(db: Session, org: str, actor: str, decision_id: str, review_id: str,
             request_id: str, settings: Settings) -> ComparisonResult:
    workspace = get_organization(db, org, lock=True)
    require_current_role(db, org, actor)
    _require_provider(workspace, settings)
    request = db.scalar(select(ReviewAssistance).where(
        ReviewAssistance.id == request_id, ReviewAssistance.organization_id == org,
        ReviewAssistance.actor_id == actor, ReviewAssistance.review_id == review_id,
    ))
    now = utc_now()
    if request is None or request.used_at or request.expires_at <= now:
        raise ReviewConflict("The preview expired or was already used. Create a new preview.")
    if request.consent_at != workspace.gemini_approved_at or request.model != generation_model(settings):
        raise ReviewConflict("Provider settings changed. Create a new preview.")
    version = _current_version(db, org, decision_id, review_id)
    if request.version_id != version.id:
        raise ReviewConflict("The active decision changed. Create a new preview.")
    preview = _build_preview(db, request, version)
    payload = _outgoing(preview)
    if request.payload_digest != generation_payload_digest(settings, payload):
        raise ReviewConflict("The excerpts or provider settings changed. Create a new preview.")
    sent_at = utc_now()
    if request.expires_at <= sent_at:
        raise ReviewConflict("The preview expired while checking evidence. Create a new preview.")
    enforce_provider_budget(db, org, sent_at)
    request.used_at = sent_at
    db.commit()
    trace("comparison_preview_consumed", organization_id=org, preview_id=request_id, excerpts=len(preview.passages))
    result = call_gemini(settings, preview, payload)

    # Recheck access and review state after the network call, without holding database locks during inference.
    workspace = get_organization(db, org, lock=True)
    require_current_role(db, org, actor)
    _require_provider(workspace, settings)
    if workspace.gemini_approved_at != request.consent_at:
        raise ReviewConflict("Provider settings changed during the request. Create a new preview.")
    current = _current_version(db, org, decision_id, review_id)
    if current.id != request.version_id or _outgoing(_build_preview(db, request, current)) != payload:
        raise ReviewConflict("Evidence changed during the request. Create a new preview.")
    trace("comparison_verified", organization_id=org, preview_id=request_id, status=result.status, findings=len(result.findings))
    return result
