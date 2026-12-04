"""Organization-scoped PostgreSQL repository and serialization helpers."""

from collections.abc import Sequence
from uuid import uuid4
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.models import (
    Entity,
    Event,
    EventEntity,
    InsightEvidence,
    MemoryInsight,
    Organization,
    Relationship,
    RelationshipEvidence,
    Source,
    SourceChunk,
)
from app.models.base import utc_now
from app.services.auth_service import (
    READ_ROLES,
    WRITE_ROLES,
    AuthContext,
    AuthorizationError,
    authorize_organization_access,
)
from app.schemas.memory import (
    AssumptionShiftSchema,
    ConnectedEntityItem,
    EntityDetailResponse,
    EntitySchema,
    EventSchema,
    EvidenceReferenceSchema,
    ExtractedEntityPreviewSchema,
    GraphResponse,
    FindingWriteRequest,
    InsightAssumptionSideSchema,
    InsightEvidenceItemSchema,
    InsightSchema,
    InsightStatusUpdateRequest,
    LayoutHintSchema,
    OrganizationSchema,
    OverviewResponse,
    OverviewStatsSchema,
    ProposedRelationshipPreviewSchema,
    RelationshipSchema,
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


def _serialize_entity(entity: Entity) -> EntitySchema:
    raw_meta = dict(entity.metadata_ or {})
    role = raw_meta.pop("role", None)
    status = raw_meta.pop("status", None)
    raw_refs = raw_meta.pop("evidenceRefs", [])

    clean_metadata = {
        str(k): str(v) for k, v in raw_meta.items() if v is not None
    }
    evidence_refs = [
        EvidenceReferenceSchema.model_validate(ref)
        for ref in raw_refs
        if isinstance(ref, dict)
    ]
    layout_hint = (
        LayoutHintSchema.model_validate(entity.layout_hint)
        if isinstance(entity.layout_hint, dict)
        else None
    )

    return EntitySchema(
        id=entity.id,
        code=entity.code or entity.id,
        name=entity.name,
        type=entity.type,
        department=entity.department or "Management",
        description=entity.description or "",
        role=str(role) if role is not None else None,
        status=str(status) if status is not None else None,
        created_at=_format_iso(entity.created_at),
        updated_at=_format_iso(entity.updated_at),
        metadata=clean_metadata,
        evidence_refs=evidence_refs,
        layout_hint=layout_hint,
    )


def _batch_load_relationship_evidence(
    db: Session,
    relationship_ids: list[str],
) -> tuple[dict[str, RelationshipEvidence], dict[str, Source], dict[int, SourceChunk]]:
    if not relationship_ids:
        return {}, {}, {}

    ev_rows = list(
        db.scalars(
            select(RelationshipEvidence)
            .where(RelationshipEvidence.relationship_id.in_(relationship_ids))
            .order_by(RelationshipEvidence.id.asc())
        ).all()
    )
    available_by_rel: dict[str, RelationshipEvidence] = {}
    source_ids: set[str] = set()
    chunk_ids: set[int] = set()
    for ev in ev_rows:
        # Never present unavailable failed-source records as available citations
        if ev.availability_status == "available" and ev.relationship_id not in available_by_rel:
            available_by_rel[ev.relationship_id] = ev
            source_ids.add(ev.source_id)
            if ev.source_chunk_id is not None:
                chunk_ids.add(ev.source_chunk_id)

    sources_by_id: dict[str, Source] = {}
    if source_ids:
        for src in db.scalars(select(Source).where(Source.id.in_(source_ids))).all():
            sources_by_id[src.id] = src

    chunks_by_id: dict[int, SourceChunk] = {}
    if chunk_ids:
        for chunk in db.scalars(select(SourceChunk).where(SourceChunk.id.in_(chunk_ids))).all():
            chunks_by_id[chunk.id] = chunk

    return available_by_rel, sources_by_id, chunks_by_id


def _linked_chunk(
    evidence: RelationshipEvidence | InsightEvidence, chunks: dict[int, SourceChunk]
) -> SourceChunk | None:
    chunk = chunks.get(evidence.source_chunk_id) if evidence.source_chunk_id is not None else None
    return chunk if chunk is not None and chunk.source_id == evidence.source_id else None


def _serialize_relationship(
    rel: Relationship,
    evidence_by_rel: dict[str, RelationshipEvidence],
    sources_by_id: dict[str, Source],
    chunks_by_id: dict[int, SourceChunk],
) -> RelationshipSchema:
    meta = dict(rel.metadata_ or {})
    ev = evidence_by_rel.get(rel.id)
    evidence_ref: EvidenceReferenceSchema | None = None
    if ev is not None:
        chunk = _linked_chunk(ev, chunks_by_id)
        resolved_excerpt = chunk.content if chunk is not None else ev.excerpt
        if resolved_excerpt:
            src = sources_by_id.get(ev.source_id)
            ev_meta = ev.metadata_ or {}
            doc_code = str(
                ev_meta.get("documentCode")
                or (src.metadata_.get("code") if src and src.metadata_ else None)
                or ev.source_id
            )
            doc_title = src.name if src is not None else doc_code
            evidence_ref = EvidenceReferenceSchema(
                id=str(ev_meta.get("evidenceRefId") or f"rel-ev-{ev.id}"),
                source_id=ev.source_id,
                source_chunk_id=chunk.id if chunk is not None else None,
                document_code=doc_code,
                document_title=doc_title,
                page_number=chunk.page_number if chunk is not None else ev.page_number,
                pdf_page=chunk.pdf_page if chunk is not None else None,
                verbatim=chunk.verbatim if chunk is not None else False,
                section=chunk.chapter_section if chunk is not None else ev_meta.get("section"),
                heading=chunk.heading if chunk is not None else None,
                excerpt=resolved_excerpt,
                evidence_classification=ev.evidence_classification,  # type: ignore[arg-type]
                captured_at=_format_iso(ev.created_at),
            )

    return RelationshipSchema(
        id=rel.id,
        source_id=rel.source_entity_id,
        target_id=rel.target_entity_id,
        source_entity_id=rel.source_entity_id,
        target_entity_id=rel.target_entity_id,
        type=rel.type,
        label=str(meta.get("label") or rel.type),
        description=str(meta.get("description") or ""),
        verified=rel.review_status == "verified",
        review_status=rel.review_status,  # type: ignore[arg-type]
        evidence_status=rel.evidence_status,  # type: ignore[arg-type]
        confidence=float(rel.confidence) if rel.confidence is not None else None,
        created_at=_format_iso(rel.created_at),
        metadata=meta,
        evidence_ref=evidence_ref,
    )


def _serialize_relationships(
    db: Session,
    relationships: list[Relationship],
) -> list[RelationshipSchema]:
    rel_ids = [r.id for r in relationships]
    evidence_by_rel, sources_by_id, chunks_by_id = _batch_load_relationship_evidence(db, rel_ids)
    return [
        _serialize_relationship(r, evidence_by_rel, sources_by_id, chunks_by_id)
        for r in relationships
    ]


def _attach_entity_evidence_refs(
    entities: list[EntitySchema],
    relationships: list[RelationshipSchema],
) -> None:
    """Populate derived entity evidenceRefs from connected RelationshipEvidence chunks."""
    refs_by_entity: dict[str, dict[tuple[str, int | None], EvidenceReferenceSchema]] = {}
    for rel in relationships:
        if rel.evidence_ref is None:
            continue
        dedup_key = (rel.evidence_ref.source_id, rel.evidence_ref.source_chunk_id)
        for eid in (rel.source_entity_id, rel.target_entity_id):
            bucket = refs_by_entity.setdefault(eid, {})
            bucket.setdefault(dedup_key, rel.evidence_ref)

    for ent in entities:
        if not ent.evidence_refs:
            derived = refs_by_entity.get(ent.id)
            if derived:
                ent.evidence_refs = list(derived.values())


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


def get_graph(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str | None = None,
) -> GraphResponse:
    """Return all entities and directional relationships scoped to an authorized organization."""
    org = require_organization(db, auth=auth, organization_id=organization_id)
    entities = list(
        db.scalars(
            select(Entity)
            .where(Entity.organization_id == org.id)
            .order_by(Entity.created_at.asc(), Entity.id.asc())
        ).all()
    )
    relationships = list(
        db.scalars(
            select(Relationship)
            .where(Relationship.organization_id == org.id)
            .order_by(Relationship.id.asc())
        ).all()
    )
    entity_schemas = [_serialize_entity(e) for e in entities]
    rel_schemas = _serialize_relationships(db, relationships)
    _attach_entity_evidence_refs(entity_schemas, rel_schemas)
    return GraphResponse(
        entities=entity_schemas,
        relationships=rel_schemas,
    )


def get_entity_detail(
    db: Session,
    entity_id: str,
    *,
    auth: AuthContext,
    organization_id: str | None = None,
) -> EntityDetailResponse:
    """Return focal entity details, connected entities, decisions, and documents."""
    org = require_organization(db, auth=auth, organization_id=organization_id)
    focal = db.scalar(
        select(Entity).where(
            Entity.id == entity_id,
            Entity.organization_id == org.id,
        )
    )
    if focal is None:
        raise NotFoundError(
            f"Entity '{entity_id}' was not found in organization '{org.id}'."
        )

    rels = list(
        db.scalars(
            select(Relationship)
            .where(
                Relationship.organization_id == org.id,
                or_(
                    Relationship.source_entity_id == entity_id,
                    Relationship.target_entity_id == entity_id,
                ),
            )
            .order_by(Relationship.id.asc())
        ).all()
    )

    peer_ids = {
        rel.target_entity_id if rel.source_entity_id == entity_id else rel.source_entity_id
        for rel in rels
    }
    peers_by_id: dict[str, EntitySchema] = {}
    if peer_ids:
        peer_rows = db.scalars(
            select(Entity).where(
                Entity.organization_id == org.id,
                Entity.id.in_(peer_ids),
            )
        ).all()
        peers_by_id = {p.id: _serialize_entity(p) for p in peer_rows}

    serialized_rels = _serialize_relationships(db, rels)
    focal_schema = _serialize_entity(focal)
    _attach_entity_evidence_refs(
        [focal_schema, *peers_by_id.values()],
        serialized_rels,
    )
    connected: list[ConnectedEntityItem] = []
    seen_decisions: dict[str, EntitySchema] = {}
    seen_docs: dict[str, EntitySchema] = {}

    for rel_schema in serialized_rels:
        if rel_schema.source_entity_id == entity_id:
            peer = peers_by_id.get(rel_schema.target_entity_id)
            direction = "outgoing"
        else:
            peer = peers_by_id.get(rel_schema.source_entity_id)
            direction = "incoming"

        if peer is None:
            continue

        connected.append(
            ConnectedEntityItem(
                entity=peer,
                relationship=rel_schema,
                direction=direction,
            )
        )
        if peer.type == "decision":
            seen_decisions[peer.id] = peer
        elif peer.type in {"document", "record"}:
            seen_docs[peer.id] = peer

    return EntityDetailResponse(
        entity=focal_schema,
        connected_entities=connected,
        related_decisions=list(seen_decisions.values()),
        supporting_documents=list(seen_docs.values()),
    )


def get_entity_neighborhood(
    db: Session,
    entity_id: str,
    *,
    auth: AuthContext,
    organization_id: str | None = None,
) -> GraphResponse:
    """Return 1-hop neighborhood around a focal entity, preserving edge directions."""
    org = require_organization(db, auth=auth, organization_id=organization_id)
    focal = db.scalar(
        select(Entity).where(
            Entity.id == entity_id,
            Entity.organization_id == org.id,
        )
    )
    if focal is None:
        raise NotFoundError(
            f"Entity '{entity_id}' was not found in organization '{org.id}'."
        )

    direct_rels = list(
        db.scalars(
            select(Relationship).where(
                Relationship.organization_id == org.id,
                or_(
                    Relationship.source_entity_id == entity_id,
                    Relationship.target_entity_id == entity_id,
                ),
            )
        ).all()
    )

    neighbor_ids = {entity_id}
    for rel in direct_rels:
        neighbor_ids.add(rel.source_entity_id)
        neighbor_ids.add(rel.target_entity_id)

    entities = list(
        db.scalars(
            select(Entity)
            .where(
                Entity.organization_id == org.id,
                Entity.id.in_(neighbor_ids),
            )
            .order_by(Entity.id.asc())
        ).all()
    )

    # Include edges connecting neighbors to one another inside the neighborhood
    neighborhood_rels = list(
        db.scalars(
            select(Relationship)
            .where(
                Relationship.organization_id == org.id,
                Relationship.source_entity_id.in_(neighbor_ids),
                Relationship.target_entity_id.in_(neighbor_ids),
            )
            .order_by(Relationship.id.asc())
        ).all()
    )

    nb_entities = [_serialize_entity(e) for e in entities]
    nb_rels = _serialize_relationships(db, neighborhood_rels)
    _attach_entity_evidence_refs(nb_entities, nb_rels)
    return GraphResponse(
        entities=nb_entities,
        relationships=nb_rels,
    )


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

    # Keep the curated passages used by existing case views. Read user uploads on demand.
    source_ids = [source.id for source in sources if not source.metadata_.get("hasOriginal")]
    chunk_rows = db.scalars(
        select(SourceChunk)
        .where(SourceChunk.source_id.in_(source_ids))
        .order_by(SourceChunk.source_id.asc(), SourceChunk.chunk_index.asc())
    ).all() if source_ids else []

    chunks_by_source: dict[str, list[SourceChunk]] = {}
    for chunk in chunk_rows:
        chunks_by_source.setdefault(chunk.source_id, []).append(chunk)

    return [_serialize_source(src, chunks_by_source.get(src.id, [])) for src in sources]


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
            select(SourceChunk)
            .where(SourceChunk.source_id == source.id)
            .order_by(SourceChunk.chunk_index.asc())
        ).all()
    return _serialize_source(source, chunks)


def _serialize_source(src: Source, src_chunks: Sequence[SourceChunk]) -> SourceSchema:
    meta = src.metadata_ or {}
    extracted = [
        ExtractedEntityPreviewSchema.model_validate(item)
        for item in meta.get("extractedEntities", [])
        if isinstance(item, dict)
    ]
    proposed = [
        ProposedRelationshipPreviewSchema.model_validate(item)
        for item in meta.get("proposedRelationships", [])
        if isinstance(item, dict)
    ]
    has_original = meta.get("hasOriginal", False)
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
        error_message=src.error_message,
        has_original=has_original,
        archived_at=_format_iso(src.archived_at) if src.archived_at is not None else None,
        extracted_entities=extracted,
        proposed_relationships=proposed,
        chunks=[
            SourceChunkSchema(
                id=chunk.id,
                chunk_index=chunk.chunk_index,
                page_number=chunk.page_number,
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


def list_timeline_events(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str | None = None,
    department: str | None = None,
    event_type: str | None = None,
    search: str | None = None,
    start_date: datetime | None = None,
    end_date: datetime | None = None,
) -> list[EventSchema]:
    """List chronological organizational events scoped to an authorized organization."""
    org = require_organization(db, auth=auth, organization_id=organization_id)
    stmt = select(Event).where(Event.organization_id == org.id)

    if department and department.lower() != "all":
        stmt = stmt.where(Event.department == department.strip())
    if event_type and event_type.lower() != "all":
        stmt = stmt.where(Event.type == event_type.strip())
    if start_date is not None:
        stmt = stmt.where(Event.occurred_at >= start_date)
    if end_date is not None:
        stmt = stmt.where(Event.occurred_at <= end_date)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Event.title.ilike(pattern),
                Event.description.ilike(pattern),
                Event.department.ilike(pattern),
            )
        )

    stmt = stmt.order_by(Event.occurred_at.desc(), Event.id.asc())
    events = list(db.scalars(stmt).all())
    if not events:
        return []

    event_ids = [e.id for e in events]
    links = db.scalars(
        select(EventEntity)
        .where(EventEntity.event_id.in_(event_ids))
        .order_by(EventEntity.event_id.asc(), EventEntity.entity_id.asc())
    ).all()

    primary_by_event: dict[str, str] = {}
    related_by_event: dict[str, list[str]] = {}
    for link in links:
        if link.role == "primary" and link.event_id not in primary_by_event:
            primary_by_event[link.event_id] = link.entity_id
        else:
            related_by_event.setdefault(link.event_id, []).append(link.entity_id)

    results: list[EventSchema] = []
    for ev in events:
        meta = ev.metadata_ or {}
        shift_raw = meta.get("assumptionShift")
        shift = (
            AssumptionShiftSchema.model_validate(shift_raw)
            if isinstance(shift_raw, dict)
            else None
        )
        related = related_by_event.get(ev.id, [])
        primary = primary_by_event.get(ev.id) or (related[0] if related else "")

        results.append(
            EventSchema(
                id=ev.id,
                timestamp=_format_iso(ev.occurred_at),
                display_date=str(
                    meta.get("displayDate") or ev.occurred_at.strftime("%b %d, %Y")
                ),
                display_time=str(
                    meta.get("displayTime") or ev.occurred_at.strftime("%H:%M")
                ),
                title=ev.title,
                summary=ev.description,
                category=ev.type,
                department=ev.department or "Management",
                primary_entity_id=primary,
                related_entity_ids=related,
                actor_name=meta.get("actorName"),
                evidence_code=meta.get("evidenceCode"),
                assumption_shift=shift,
            )
        )
    return results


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
                source_id=ev.source_id,
                source_chunk_id=chunk.id if chunk is not None else None,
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
        department=str(meta.get("department") or "Safety Oversight"),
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
    chunks = db.scalars(
        select(SourceChunk).join(Source, Source.id == SourceChunk.source_id).where(
            Source.organization_id == insight.organization_id, Source.archived_at.is_(None), SourceChunk.id.in_(additions),
        )
    ).all() if additions else []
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
            insight_id=insight.id, source_id=chunk.source_id, source_chunk_id=chunk.id,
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


def get_overview(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str | None = None,
) -> OverviewResponse:
    """Return workspace overview dataset and real PostgreSQL-computed counts."""
    org = get_organization(db, auth=auth, organization_id=organization_id)
    orgs = list_organizations_for_auth(db, auth=auth)
    graph = get_graph(db, auth=auth, organization_id=org.id)
    sources = list_sources(db, auth=auth, organization_id=org.id)
    events = list_timeline_events(db, auth=auth, organization_id=org.id)
    insights = list_insights(db, auth=auth, organization_id=org.id)

    evidence_supported = sum(
        1 for rel in graph.relationships if rel.evidence_status == "supported"
    )
    open_insights = sum(1 for ins in insights if ins.status == "open")
    recent_decisions = [e for e in graph.entities if e.type == "decision"]

    stats = OverviewStatsSchema(
        total_entities=len(graph.entities),
        total_relationships=len(graph.relationships),
        evidence_supported_relationships=evidence_supported,
        total_sources=len(sources),
        total_events=len(events),
        open_insights=open_insights,
    )

    return OverviewResponse(
        organization=org,
        organizations=orgs,
        entities=graph.entities,
        relationships=graph.relationships,
        sources=sources,
        events=events,
        insights=insights,
        conversations=[],
        notifications=[],
        stats=stats,
        recent_decisions=recent_decisions,
        recent_events=events[:4],
    )
