"""Organization-scoped PostgreSQL repository and serialization helpers."""

from base64 import urlsafe_b64decode, urlsafe_b64encode
from binascii import Error as Base64Error
from collections.abc import Sequence
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from sqlalchemy import or_, select, tuple_
from sqlalchemy.orm import Session

from app.models import (
    ExtractionRevision,
    InsightEvidence,
    MemoryInsight,
    Organization,
    Source,
    SourceChunk,
)
from app.models.base import utc_now
from app.models.source import SourceStatus
from app.services.auth_service import (
    READ_ROLES,
    WRITE_ROLES,
    AuthContext,
    AuthorizationError,
    authorize_organization_access,
)
from app.schemas.memory import (
    EvidenceReferenceSchema,
    FindingWriteRequest,
    InsightAssumptionSideSchema,
    InsightEvidenceItemSchema,
    InsightSchema,
    InsightStatusUpdateRequest,
    OrganizationSchema,
    PassageDetailSchema,
    PassageLocator,
    SourceChunkSchema,
    SourceSchema,
    SourceUpdateRequest,
    WorkspaceResponse,
)

ALLOWED_INSIGHT_TRANSITIONS: dict[str, set[str]] = {
    "open": {"open", "monitoring", "reviewed"},
    "monitoring": {"open", "monitoring", "reviewed"},
    "reviewed": {"open", "monitoring", "reviewed"},
}


class NotFoundError(LookupError):
    """Raised when a requested record does not exist in the target organization."""


class InvalidStateTransitionError(ValueError):
    """Raised when an invalid status value or transition is requested."""


def _format_iso(dt: datetime) -> str:
    utc_dt = (
        dt.astimezone(timezone.utc)
        if dt.tzinfo is not None
        else dt.replace(tzinfo=timezone.utc)
    )
    return utc_dt.isoformat().replace("+00:00", "Z")


def _serialize_organization(org: Organization) -> OrganizationSchema:
    meta = org.metadata_ or {}
    return OrganizationSchema(
        id=org.id,
        name=org.name,
        subtitle=org.description or "",
        disclaimer=org.disclaimer or meta.get("disclaimer"),
        is_empty=meta.get("isEmpty"),
        region=str(meta.get("region", "")),
    )


def _linked_chunk(
    evidence: InsightEvidence, chunks: dict[int, SourceChunk]
) -> SourceChunk | None:
    chunk = chunks.get(evidence.source_chunk_id) if evidence.source_chunk_id is not None else None
    return chunk if chunk is not None and chunk.source_id == evidence.source_id else None


def require_organization(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str | None = None,
    allowed_roles: frozenset[str] = READ_ROLES,
) -> Organization:
    """Verify user membership + role and return the scoped Organization row."""
    membership = authorize_organization_access(
        auth,
        requested_org_id=organization_id,
        allowed_roles=allowed_roles,
    )
    org = db.get(Organization, membership.organization_id)
    if org is None:
        raise AuthorizationError("Access denied for the requested organization.")
    return org


def get_organization(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str | None = None,
) -> OrganizationSchema:
    """Return a single serialized organization authorized for the user."""
    org = require_organization(db, auth=auth, organization_id=organization_id)
    return _serialize_organization(org)


def list_organizations_for_auth(
    db: Session,
    *,
    auth: AuthContext,
) -> list[OrganizationSchema]:
    """Return only organizations where the authenticated user holds active membership."""
    org_ids = auth.allowed_organization_ids
    if not org_ids:
        return []
    orgs = db.scalars(
        select(Organization)
        .where(Organization.id.in_(org_ids))
        .order_by(Organization.created_at.asc(), Organization.id.asc())
    ).all()
    return [_serialize_organization(o) for o in orgs]


def list_sources(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str | None = None,
    status: str | None = None,
    department: str | None = None,
    file_type: str | None = None,
    include_curated_text: bool = True,
    include_archived: bool = False,
) -> list[SourceSchema]:
    """List source documents scoped to an authorized organization with optional filters."""
    org = require_organization(db, auth=auth, organization_id=organization_id)
    stmt = select(Source).where(Source.organization_id == org.id)
    if not include_archived:
        stmt = stmt.where(Source.archived_at.is_(None))
    if status:
        stmt = stmt.where(Source.status == status.strip().lower())
    if department:
        stmt = stmt.where(Source.department == department.strip())
    if file_type:
        stmt = stmt.where(Source.file_type == file_type.strip().upper())

    stmt = stmt.order_by(Source.uploaded_at.desc(), Source.id.asc())
    sources = list(db.scalars(stmt).all())
    if not include_curated_text:
        return [_serialize_source(source, []) for source in sources]

    # Older source records can include stored excerpts. Read uploaded passages on demand.
    source_ids = [source.id for source in sources if not source.has_original]
    chunk_rows = db.scalars(
        select(SourceChunk)
        .where(SourceChunk.source_id.in_(source_ids))
        .order_by(SourceChunk.source_id.asc(), SourceChunk.chunk_index.asc())
    ).all() if source_ids else []

    chunks_by_source: dict[str, list[SourceChunk]] = {}
    for chunk in chunk_rows:
        chunks_by_source.setdefault(chunk.source_id, []).append(chunk)

    return [_serialize_source(src, chunks_by_source.get(src.id, [])) for src in sources]


def source_library(
    db: Session, *, auth: AuthContext, organization_id: str | None,
    query: str, archived: bool, cursor: str | None,
) -> tuple[list[SourceSchema], str | None]:
    org = require_organization(db, auth=auth, organization_id=organization_id)
    scope = Source.archived_at.is_not(None) if archived else Source.archived_at.is_(None)
    statement = select(Source).where(Source.organization_id == org.id, scope)
    if query := query.strip():
        statement = statement.where(or_(
            Source.name.icontains(query, autoescape=True),
            Source.original_filename.icontains(query, autoescape=True),
        ))
    if cursor:
        try:
            timestamp, source_id = urlsafe_b64decode(cursor).decode().split("|", 1)
            uploaded = datetime.fromisoformat(timestamp)
            if uploaded.tzinfo is None or not 0 < len(source_id) <= 64:
                raise ValueError()
        except (ValueError, UnicodeError, Base64Error) as exc:
            raise ValueError("Invalid library cursor.") from exc
        statement = statement.where(tuple_(Source.uploaded_at, Source.id) < (uploaded, source_id))

    page_size = 30
    rows = list(db.scalars(
        statement.order_by(Source.uploaded_at.desc(), Source.id.desc()).limit(page_size + 1),
    ))
    shown = rows[:page_size]
    next_cursor = None
    if len(rows) > page_size:
        last = shown[-1]
        next_cursor = urlsafe_b64encode(f"{last.uploaded_at.isoformat()}|{last.id}".encode()).decode()
    return [_serialize_source(source, []) for source in shown], next_cursor


def passage_locator(chunk: SourceChunk) -> PassageLocator | None:
    if chunk.locator_kind is not None:
        return PassageLocator(kind=chunk.locator_kind, start=chunk.locator_start, end=chunk.locator_end)
    page = chunk.pdf_page
    return PassageLocator(kind="page", start=page, end=page) if page and page > 0 else None


def active_passages(statement):
    return statement.join(ExtractionRevision, ExtractionRevision.id == SourceChunk.revision_id).where(
        ExtractionRevision.superseded_at.is_(None),
    )


def eligible_passages(statement):
    return active_passages(statement).where(
        Source.status == SourceStatus.COMPLETED.value,
        Source.archived_at.is_(None),
        or_(Source.has_original, SourceChunk.metadata_["verbatim"].as_boolean().is_(True)),
    )


def lock_available_passages(db: Session, organization_id: str, passage_ids: set[int]) -> list[SourceChunk]:
    """Lock each source before checking that new citations still point to current evidence."""
    if not passage_ids:
        return []
    candidates = select(SourceChunk).join(Source, Source.id == SourceChunk.source_id).where(
        Source.organization_id == organization_id, SourceChunk.id.in_(passage_ids),
    )
    db.scalars(
        select(Source.id).where(Source.id.in_(candidates.with_only_columns(SourceChunk.source_id)))
        .order_by(Source.id).with_for_update(read=True, of=Source)
    ).all()
    return list(db.scalars(eligible_passages(candidates)))


def serialize_passage(source: Source, chunk: SourceChunk) -> EvidenceReferenceSchema:
    locator = passage_locator(chunk)
    return EvidenceReferenceSchema(
        id=f"chunk-{chunk.id}",
        organization_id=source.organization_id,
        source_id=source.id,
        revision_id=chunk.revision_id,
        source_chunk_id=chunk.id,
        document_code=source.metadata_.get("code") or source.id,
        document_title=source.name,
        page_number=chunk.page_number,
        locator=locator,
        pdf_page=locator.start if locator and locator.kind == "page" else None,
        section=chunk.chapter_section,
        heading=chunk.heading,
        excerpt=chunk.content,
        verbatim=chunk.verbatim,
        captured_at=_format_iso(source.uploaded_at),
        publication_date=source.publication_date,
    )


def get_passage_detail(
    db: Session, *, auth: AuthContext, organization_id: str, source_id: str, chunk_id: int,
) -> PassageDetailSchema:
    org = require_organization(db, auth=auth, organization_id=organization_id)
    match = db.execute(
        select(Source, SourceChunk, ExtractionRevision.superseded_at)
        .join(SourceChunk, SourceChunk.source_id == Source.id)
        .join(ExtractionRevision, ExtractionRevision.id == SourceChunk.revision_id)
        .where(Source.organization_id == org.id, Source.id == source_id, SourceChunk.id == chunk_id)
    ).one_or_none()
    if match is None:
        raise NotFoundError("This passage is unavailable.")
    source, chunk, superseded_at = match
    neighbors = select(SourceChunk).where(SourceChunk.revision_id == chunk.revision_id)
    index = SourceChunk.chunk_index
    previous = db.scalar(neighbors.where(index < chunk.chunk_index).order_by(index.desc()).limit(1))
    following = db.scalar(neighbors.where(index > chunk.chunk_index).order_by(index).limit(1))
    return PassageDetailSchema(
        source=_serialize_source(source, []),
        passage=serialize_passage(source, chunk),
        previous=serialize_passage(source, previous) if previous is not None else None,
        following=serialize_passage(source, following) if following is not None else None,
        superseded=superseded_at is not None,
    )


def get_source_record(
    db: Session,
    *,
    auth: AuthContext,
    source_id: str,
    organization_id: str | None,
    write: bool = False,
) -> Source:
    org = require_organization(
        db, auth=auth, organization_id=organization_id,
        allowed_roles=WRITE_ROLES if write else READ_ROLES,
    )
    stmt = select(Source).where(Source.id == source_id, Source.organization_id == org.id)
    source = db.scalar(stmt.with_for_update() if write else stmt)
    if source is None:
        raise NotFoundError("Source not found in this workspace.")
    return source


def update_source(
    db: Session, *, auth: AuthContext, source_id: str, organization_id: str | None,
    payload: SourceUpdateRequest,
) -> SourceSchema:
    source = get_source_record(db, auth=auth, source_id=source_id, organization_id=organization_id, write=True)
    if payload.title is not None:
        source.name = payload.title
    if "department" in payload.model_fields_set:
        source.department = payload.department or None
    if payload.archived is not None:
        source.archived_at = (source.archived_at or utc_now()) if payload.archived else None
    db.commit()
    return _serialize_source(source, [])


def get_source(
    db: Session,
    *,
    auth: AuthContext,
    source_id: str,
    organization_id: str | None,
    include_chunks: bool = True,
) -> SourceSchema:
    source = get_source_record(db, auth=auth, source_id=source_id, organization_id=organization_id)
    chunks: Sequence[SourceChunk] = []
    if include_chunks:
        chunks = db.scalars(
            active_passages(select(SourceChunk))
            .where(SourceChunk.source_id == source.id)
            .order_by(SourceChunk.chunk_index.asc())
        ).all()
    return _serialize_source(source, chunks)


def _serialize_source(src: Source, src_chunks: Sequence[SourceChunk]) -> SourceSchema:
    meta = src.metadata_ or {}
    has_original = src.has_original
    return SourceSchema(
        id=src.id,
        code=str(meta.get("code") or src.id),
        filename=src.original_filename or src.name,
        title=src.name,
        file_type=src.file_type,
        file_size_kb=max(0, round((src.file_size_bytes or 0) / 1024)),
        department=src.department or "Unassigned",
        uploaded_by=str(meta.get("uploadedBy") or "Unknown"),
        uploaded_at=_format_iso(src.uploaded_at),
        status=src.status,  # type: ignore[arg-type]
        extraction_summary=str(meta.get("extractionSummary") or ""),
        source_url=src.source_url,
        publisher=src.publisher,
        publication_date=src.publication_date,
        citation_text=src.citation_text,
        checksum_sha256=src.checksum_sha256,
        retrieved_at=(
            _format_iso(src.retrieved_at)
            if src.retrieved_at is not None
            else None
        ),
        page_count=meta.get("pageCount"),
        pages_without_text=meta.get("pagesWithoutText"),
        error_message=src.error_message,
        has_original=has_original,
        archived_at=_format_iso(src.archived_at) if src.archived_at is not None else None,
        chunks=[
            SourceChunkSchema(
                id=chunk.id,
                chunk_index=chunk.chunk_index,
                page_number=chunk.page_number,
                locator=passage_locator(chunk),
                pdf_page=chunk.pdf_page,
                verbatim=chunk.verbatim,
                chapter_section=chunk.chapter_section,
                heading=chunk.heading,
                content=chunk.content,
            )
            for chunk in src_chunks
        ],
        raw_excerpt="" if has_original else "\n\n".join(chunk.content for chunk in src_chunks),
    )


def _serialize_insight(
    insight: MemoryInsight,
    evidence_rows: list[InsightEvidence],
    chunks_by_id: dict[int, SourceChunk] | None = None,
) -> InsightSchema:
    meta = insight.metadata_ or {}
    orig_raw = meta.get("originalAssumption") or {
        "label": "Earlier Documentation",
        "value": "",
        "sourceCode": "",
        "sourceTitle": "",
        "date": "",
    }
    new_raw = meta.get("newEvidence") or {
        "label": "Subsequent Evidence",
        "value": "",
        "sourceCode": "",
        "sourceTitle": "",
        "date": "",
    }

    chunk_map = chunks_by_id or {}
    evidence_items: list[InsightEvidenceItemSchema] = []
    for ev in evidence_rows:
        chunk = _linked_chunk(ev, chunk_map)
        evidence_items.append(
            InsightEvidenceItemSchema(
                id=ev.id,
                source_id=ev.source_id,
                source_chunk_id=chunk.id if chunk is not None else None,
                locator=passage_locator(chunk) if chunk is not None else None,
                evidence_role=ev.evidence_role,  # type: ignore[arg-type]
                evidence_classification=ev.evidence_classification,  # type: ignore[arg-type]
                page_number=chunk.page_number if chunk is not None else ev.page_number,
                pdf_page=chunk.pdf_page if chunk is not None else None,
                verbatim=chunk.verbatim if chunk is not None else False,
                chapter_section=chunk.chapter_section if chunk is not None else None,
                heading=chunk.heading if chunk is not None else None,
                excerpt=chunk.content if chunk is not None else ev.excerpt,
            )
        )
    supporting_source_ids = [ev.source_id for ev in evidence_rows]

    return InsightSchema(
        id=insight.id,
        code=str(meta.get("code") or insight.id),
        title=insight.title,
        category=insight.type,
        evidence_classification=insight.evidence_classification,  # type: ignore[arg-type]
        archived_at=_format_iso(insight.archived_at) if insight.archived_at is not None else None,
        severity=insight.severity,  # type: ignore[arg-type]
        status=insight.status,  # type: ignore[arg-type]
        detected_at=str(meta.get("detectedAt") or _format_iso(insight.created_at)),
        department=str(meta.get("department") or "Unassigned"),
        summary=insight.description,
        reasoning=str(meta.get("reasoning") or ""),
        original_assumption=InsightAssumptionSideSchema.model_validate(orig_raw),
        new_evidence=InsightAssumptionSideSchema.model_validate(new_raw),
        related_decision_id=str(meta.get("relatedDecisionId") or ""),
        affected_entity_ids=[
            str(eid) for eid in meta.get("affectedEntityIds", [])
        ],
        supporting_source_ids=supporting_source_ids,
        confidence=float(insight.confidence) if insight.confidence is not None else None,
        reviewed_by=meta.get("reviewedBy"),
        reviewed_at=(
            _format_iso(insight.reviewed_at)
            if insight.reviewed_at is not None
            else None
        ),
        evidence=evidence_items,
    )


def _batch_load_insight_chunks(
    db: Session,
    ev_rows: list[InsightEvidence],
) -> dict[int, SourceChunk]:
    chunk_ids = {ev.source_chunk_id for ev in ev_rows if ev.source_chunk_id is not None}
    if not chunk_ids:
        return {}
    return {
        chunk.id: chunk
        for chunk in db.scalars(
            select(SourceChunk).where(SourceChunk.id.in_(chunk_ids))
        ).all()
    }


def list_insights(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str | None = None,
    status: str | None = None,
    include_archived: bool = False,
) -> list[InsightSchema]:
    """List memory insights scoped to an authorized organization with optional status filter."""
    org = require_organization(db, auth=auth, organization_id=organization_id)
    stmt = select(MemoryInsight).where(MemoryInsight.organization_id == org.id)
    if not include_archived:
        stmt = stmt.where(MemoryInsight.archived_at.is_(None))
    if status and status.lower() != "all":
        stmt = stmt.where(MemoryInsight.status == status.strip().lower())
    stmt = stmt.order_by(MemoryInsight.id.asc())

    insights = list(db.scalars(stmt).all())
    if not insights:
        return []

    insight_ids = [i.id for i in insights]
    ev_rows = list(
        db.scalars(
            select(InsightEvidence)
            .where(InsightEvidence.insight_id.in_(insight_ids))
            .order_by(InsightEvidence.insight_id.asc(), InsightEvidence.source_id.asc())
        ).all()
    )
    chunks_by_id = _batch_load_insight_chunks(db, ev_rows)

    ev_by_insight: dict[str, list[InsightEvidence]] = {}
    for ev in ev_rows:
        ev_by_insight.setdefault(ev.insight_id, []).append(ev)

    return [
        _serialize_insight(ins, ev_by_insight.get(ins.id, []), chunks_by_id)
        for ins in insights
    ]


def update_insight_status(
    db: Session,
    insight_id: str,
    payload: InsightStatusUpdateRequest,
    *,
    auth: AuthContext,
    organization_id: str | None = None,
) -> InsightSchema:
    """Persist a validated review status transition on a MemoryInsight."""
    insight = _get_insight(db, auth=auth, insight_id=insight_id, organization_id=organization_id, write=True)
    if insight.archived_at is not None:
        raise InvalidStateTransitionError("Restore this finding before reviewing it.")

    allowed = ALLOWED_INSIGHT_TRANSITIONS.get(insight.status, set())
    if payload.status not in allowed:
        raise InvalidStateTransitionError(
            f"Transition from '{insight.status}' to '{payload.status}' is not allowed."
        )

    updated_meta: dict[str, Any] = dict(insight.metadata_ or {})
    insight.status = payload.status
    if payload.status == "reviewed":
        insight.reviewed_at = utc_now()
        updated_meta["reviewedBy"] = auth.user.full_name
    else:
        insight.reviewed_at = None
        updated_meta.pop("reviewedBy", None)

    insight.metadata_ = updated_meta
    db.commit()
    return _insight_response(db, insight)


def _get_insight(
    db: Session, *, auth: AuthContext, insight_id: str, organization_id: str | None, write: bool = False,
) -> MemoryInsight:
    org = require_organization(
        db, auth=auth, organization_id=organization_id,
        allowed_roles=WRITE_ROLES if write else READ_ROLES,
    )
    stmt = select(MemoryInsight).where(MemoryInsight.id == insight_id, MemoryInsight.organization_id == org.id)
    insight = db.scalar(stmt.with_for_update() if write else stmt)
    if insight is None:
        raise NotFoundError("Finding not found in this workspace.")
    return insight


def _insight_response(db: Session, insight: MemoryInsight) -> InsightSchema:
    evidence = db.scalars(
        select(InsightEvidence)
        .where(InsightEvidence.insight_id == insight.id)
        .order_by(InsightEvidence.source_id, InsightEvidence.id)
    ).all()
    return _serialize_insight(insight, list(evidence), _batch_load_insight_chunks(db, evidence))


def get_insight(
    db: Session, *, auth: AuthContext, insight_id: str, organization_id: str | None,
) -> InsightSchema:
    return _insight_response(db, _get_insight(db, auth=auth, insight_id=insight_id, organization_id=organization_id))


def write_finding(
    db: Session, *, auth: AuthContext, organization_id: str | None, payload: FindingWriteRequest,
    insight_id: str | None = None,
) -> InsightSchema:
    if insight_id is None:
        org = require_organization(db, auth=auth, organization_id=organization_id, allowed_roles=WRITE_ROLES)
        insight = MemoryInsight(
            id=f"finding-{uuid4().hex}", organization_id=org.id, type="Finding",
            title=payload.title, description=payload.summary,
        )
    else:
        insight = _get_insight(db, auth=auth, insight_id=insight_id, organization_id=organization_id, write=True)
        if insight.archived_at is not None:
            raise InvalidStateTransitionError("Restore this finding before editing it.")

    links = db.scalars(select(InsightEvidence).where(InsightEvidence.insight_id == insight.id)).all()
    current_ids = {link.source_chunk_id for link in links if link.source_chunk_id is not None}
    requested_ids = set(payload.chunk_ids) if payload.chunk_ids is not None else current_ids
    additions = requested_ids - current_ids
    chunks = lock_available_passages(db, insight.organization_id, additions)
    if {chunk.id for chunk in chunks} != additions:
        raise ValueError("Choose available passages from this workspace.")

    changed = payload.title != insight.title or payload.summary != insight.description or requested_ids != current_ids
    if changed and insight.status == "reviewed":
        insight.status = "open"
        insight.reviewed_at = None
        insight.metadata_ = {k: v for k, v in (insight.metadata_ or {}).items() if k != "reviewedBy"}
    insight.title = payload.title
    insight.description = payload.summary
    db.add(insight)
    db.flush()
    for link in links:
        if link.source_chunk_id is not None and link.source_chunk_id not in requested_ids:
            db.delete(link)
    for chunk in chunks:
        db.add(InsightEvidence(
            organization_id=insight.organization_id, insight_id=insight.id,
            source_id=chunk.source_id, source_chunk_id=chunk.id,
            evidence_role="contextual",
        ))
    db.commit()
    return _insight_response(db, insight)


def archive_finding(
    db: Session, *, auth: AuthContext, insight_id: str, organization_id: str | None, archived: bool,
) -> InsightSchema:
    insight = _get_insight(db, auth=auth, insight_id=insight_id, organization_id=organization_id, write=True)
    insight.archived_at = (insight.archived_at or utc_now()) if archived else None
    db.commit()
    return _insight_response(db, insight)


def get_workspace(
    db: Session, *, auth: AuthContext, organization_id: str | None = None
) -> WorkspaceResponse:
    organization = get_organization(db, auth=auth, organization_id=organization_id)
    return WorkspaceResponse(
        organization=organization,
        organizations=list_organizations_for_auth(db, auth=auth),
        sources=list_sources(db, auth=auth, organization_id=organization.id, include_curated_text=False, include_archived=True),
        insights=list_insights(db, auth=auth, organization_id=organization.id, include_archived=True),
    )
