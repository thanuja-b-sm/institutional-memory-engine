"""Workspace-scoped curation, hypothesis assessment, and reassessment services."""

from datetime import timezone
from decimal import Decimal
import re
from uuid import uuid4

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.models import (
    Decision,
    DecisionVersion,
    Entity,
    Incident,
    IncidentAnalysis,
    IncidentReassessment,
    KnowledgeEdge,
    KnowledgeEdgeEvidence,
    KnowledgeReviewEvent,
    MemoryInsight,
    Source,
    SourceChunk,
)
from app.models.base import utc_now
from app.schemas.knowledge_map import (
    CauseHypothesisCreateRequest,
    CauseHypothesisReviewRequest,
    EdgeEvidenceInput,
    EdgeReviewRequest,
    IncidentAnalysisSchema,
    IncidentKnowledgeDetailSchema,
    IncidentReassessmentCreateRequest,
    IncidentReassessmentSchema,
    KnowledgeEdgeEvidenceSchema,
    KnowledgeEdgeSchema,
    KnowledgeNodeKind,
    KnowledgeReviewEventSchema,
    ManualEdgeCreateRequest,
)
from app.services.auth_service import AuthContext, WRITE_ROLES
from app.services.memory_repository import NotFoundError, passage_locator, require_organization

CONCEPT_NODE_KINDS = frozenset({
    "incident",
    "decision",
    "cause_hypothesis",
    "department",
    "responsibility",
    "action",
    "outcome",
})


def normalize_concept_key(value: str) -> str:
    return re.sub(r"\s+", " ", value.strip()).casefold()


def ensure_concept_entity(
    db: Session,
    *,
    organization_id: str,
    kind: str,
    name: str,
    description: str | None = None,
    department: str | None = None,
    epistemic_category: str = "hypothesis",
    assessment_status: str = "under_investigation",
) -> Entity:
    """Reuse an existing concept entity by normalized name/type or create one."""
    if kind not in CONCEPT_NODE_KINDS:
        raise ValueError(f"Unsupported concept node kind: {kind}")
    cleaned = re.sub(r"\s+", " ", name.strip())[:255]
    if not cleaned:
        raise ValueError("Concept name must not be blank.")
    norm = normalize_concept_key(cleaned)
    existing = db.scalars(
        select(Entity).where(Entity.organization_id == organization_id, Entity.type == kind)
    ).all()
    for row in existing:
        if normalize_concept_key(row.name) == norm:
            return row

    entity = Entity(
        id=f"{kind[:4]}-{uuid4().hex[:12]}",
        organization_id=organization_id,
        type=kind,
        name=cleaned,
        description=description,
        department=department,
        metadata_={
            "epistemicCategory": epistemic_category,
            "assessmentStatus": assessment_status,
            "normalizedKey": norm,
        },
    )
    db.add(entity)
    db.flush()
    return entity


def verify_node_exists(db: Session, organization_id: str, kind: KnowledgeNodeKind, record_id: str) -> None:
    """Confirm the referenced IME record or concept entity belongs to this workspace."""
    if kind == "incident":
        found = db.scalar(select(Incident.id).where(Incident.organization_id == organization_id, Incident.id == record_id))
        if found is None:
            found = db.scalar(
                select(Entity.id).where(
                    Entity.organization_id == organization_id, Entity.type == "incident", Entity.id == record_id
                )
            )
    elif kind == "finding":
        found = db.scalar(
            select(MemoryInsight.id).where(MemoryInsight.organization_id == organization_id, MemoryInsight.id == record_id)
        )
    elif kind == "decision":
        found = db.scalar(select(Decision.id).where(Decision.organization_id == organization_id, Decision.id == record_id))
        if found is None:
            found = db.scalar(
                select(Entity.id).where(
                    Entity.organization_id == organization_id, Entity.type == "decision", Entity.id == record_id
                )
            )
    elif kind == "source":
        found = db.scalar(select(Source.id).where(Source.organization_id == organization_id, Source.id == record_id))
    elif kind == "passage":
        try:
            chunk_id = int(record_id)
        except ValueError as exc:
            raise NotFoundError("Passage not found in this workspace.") from exc
        found = db.scalar(
            select(SourceChunk.id)
            .join(Source, Source.id == SourceChunk.source_id)
            .where(Source.organization_id == organization_id, SourceChunk.id == chunk_id)
        )
    elif kind == "reassessment":
        found = db.scalar(
            select(IncidentReassessment.id).where(
                IncidentReassessment.organization_id == organization_id, IncidentReassessment.id == record_id
            )
        )
    else:
        found = db.scalar(
            select(Entity.id).where(
                Entity.organization_id == organization_id, Entity.type == kind, Entity.id == record_id
            )
        )
    if found is None:
        raise NotFoundError(f"{kind.replace('_', ' ').capitalize()} not found in this workspace.")


def resolve_evidence_inputs(
    db: Session, organization_id: str, items: list[EdgeEvidenceInput]
) -> list[dict]:
    """Validate workspace ownership of every evidence reference before linking."""
    resolved: list[dict] = []
    for item in items:
        source_id = item.source_id
        chunk_id = item.source_chunk_id
        if chunk_id is not None:
            row = db.execute(
                select(SourceChunk, Source)
                .join(Source, Source.id == SourceChunk.source_id)
                .where(Source.organization_id == organization_id, SourceChunk.id == chunk_id)
            ).one_or_none()
            if row is None:
                raise NotFoundError("Cited passage is unavailable in this workspace.")
            chunk, src = row
            source_id = src.id
            locator = passage_locator(chunk)
            resolved.append({
                "evidence_role": item.evidence_role,
                "source_id": source_id,
                "source_chunk_id": chunk.id,
                "incident_id": item.incident_id,
                "decision_version_id": item.decision_version_id,
                "quote": item.quote,
                "document_title": src.name,
                "locator": locator.model_dump() if locator else None,
                "page_number": chunk.page_number,
            })
            continue
        if source_id is not None:
            src = db.scalar(select(Source).where(Source.organization_id == organization_id, Source.id == source_id))
            if src is None:
                raise NotFoundError("Cited source is unavailable in this workspace.")
        if item.incident_id is not None:
            inc = db.scalar(
                select(Incident.id).where(Incident.organization_id == organization_id, Incident.id == item.incident_id)
            )
            if inc is None:
                raise NotFoundError("Cited incident is unavailable in this workspace.")
        if item.decision_version_id is not None:
            ver = db.scalar(
                select(DecisionVersion.id).where(
                    DecisionVersion.organization_id == organization_id,
                    DecisionVersion.id == item.decision_version_id,
                )
            )
            if ver is None:
                raise NotFoundError("Cited decision version is unavailable in this workspace.")
        if source_id is None and item.incident_id is None and item.decision_version_id is None:
            raise ValueError("Each evidence link must reference a source, passage, incident, or decision version.")
        resolved.append({
            "evidence_role": item.evidence_role,
            "source_id": source_id,
            "source_chunk_id": None,
            "incident_id": item.incident_id,
            "decision_version_id": item.decision_version_id,
            "quote": item.quote,
            "document_title": None,
            "locator": None,
            "page_number": None,
        })
    return resolved


def _attach_edge_evidence(db: Session, organization_id: str, edge_id: str, resolved_items: list[dict]) -> None:
    existing_keys = {
        (row.evidence_role, row.source_id, row.source_chunk_id, row.incident_id, row.decision_version_id)
        for row in db.scalars(select(KnowledgeEdgeEvidence).where(KnowledgeEdgeEvidence.edge_id == edge_id))
    }
    for item in resolved_items:
        key = (
            item["evidence_role"],
            item["source_id"],
            item["source_chunk_id"],
            item["incident_id"],
            item["decision_version_id"],
        )
        if key in existing_keys:
            continue
        existing_keys.add(key)
        db.add(
            KnowledgeEdgeEvidence(
                organization_id=organization_id,
                edge_id=edge_id,
                evidence_role=item["evidence_role"],
                source_id=item["source_id"],
                source_chunk_id=item["source_chunk_id"],
                incident_id=item["incident_id"],
                decision_version_id=item["decision_version_id"],
                quote=item["quote"],
            )
        )


def create_or_merge_edge(
    db: Session,
    *,
    organization_id: str,
    source_kind: KnowledgeNodeKind,
    source_id: str,
    target_kind: KnowledgeNodeKind,
    target_id: str,
    relationship_type: str,
    epistemic_category: str,
    review_status: str,
    hypothesis_status: str | None = None,
    confidence: float | None = None,
    rationale: str | None = None,
    origin: str = "human",
    analysis_id: str | None = None,
    supersedes_edge_id: str | None = None,
    actor_id: str | None = None,
    actor_name: str | None = None,
    evidence_items: list[dict] | None = None,
) -> KnowledgeEdge:
    """Create a knowledge edge or merge evidence into an existing active/pending edge."""
    existing = db.scalar(
        select(KnowledgeEdge).where(
            KnowledgeEdge.organization_id == organization_id,
            KnowledgeEdge.source_kind == source_kind,
            KnowledgeEdge.source_id == source_id,
            KnowledgeEdge.target_kind == target_kind,
            KnowledgeEdge.target_id == target_id,
            KnowledgeEdge.relationship_type == relationship_type,
            KnowledgeEdge.review_status.in_(("pending_review", "approved")),
        )
    )
    if existing is not None:
        if evidence_items:
            _attach_edge_evidence(db, organization_id, existing.id, evidence_items)
        if rationale and not existing.rationale:
            existing.rationale = rationale
        if analysis_id and not existing.analysis_id:
            existing.analysis_id = analysis_id
        db.flush()
        return existing

    now = utc_now()
    edge = KnowledgeEdge(
        id=f"edge-{uuid4().hex[:14]}",
        organization_id=organization_id,
        source_kind=source_kind,
        source_id=source_id,
        target_kind=target_kind,
        target_id=target_id,
        relationship_type=relationship_type,
        epistemic_category=epistemic_category,
        review_status=review_status,
        hypothesis_status=hypothesis_status,
        confidence=Decimal(f"{confidence:.3f}") if confidence is not None else None,
        rationale=rationale,
        origin=origin,
        analysis_id=analysis_id,
        supersedes_edge_id=supersedes_edge_id,
        reviewed_by_id=actor_id if review_status == "approved" else None,
        reviewed_by_name=actor_name if review_status == "approved" else None,
        reviewed_at=now if review_status == "approved" else None,
    )
    db.add(edge)
    db.flush()
    if evidence_items:
        _attach_edge_evidence(db, organization_id, edge.id, evidence_items)
    if actor_name:
        db.add(
            KnowledgeReviewEvent(
                organization_id=organization_id,
                target_kind="edge",
                target_id=edge.id,
                action="created",
                previous_status=None,
                new_status=review_status,
                note=rationale,
                actor_id=actor_id,
                actor_name=actor_name,
                occurred_at=now,
            )
        )
    db.flush()
    return edge


def serialize_edges(db: Session, organization_id: str, edges: list[KnowledgeEdge]) -> list[KnowledgeEdgeSchema]:
    if not edges:
        return []
    edge_ids = [edge.id for edge in edges]
    ev_rows = db.execute(
        select(KnowledgeEdgeEvidence, Source, SourceChunk)
        .outerjoin(Source, Source.id == KnowledgeEdgeEvidence.source_id)
        .outerjoin(SourceChunk, SourceChunk.id == KnowledgeEdgeEvidence.source_chunk_id)
        .where(
            KnowledgeEdgeEvidence.organization_id == organization_id,
            KnowledgeEdgeEvidence.edge_id.in_(edge_ids),
        )
        .order_by(KnowledgeEdgeEvidence.id)
    ).all()
    by_edge: dict[str, list[KnowledgeEdgeEvidenceSchema]] = {eid: [] for eid in edge_ids}
    for ev, src, chunk in ev_rows:
        locator = passage_locator(chunk) if chunk is not None else None
        by_edge[ev.edge_id].append(
            KnowledgeEdgeEvidenceSchema(
                id=ev.id,
                evidence_role=ev.evidence_role,
                source_id=ev.source_id,
                source_chunk_id=ev.source_chunk_id,
                incident_id=ev.incident_id,
                decision_version_id=ev.decision_version_id,
                quote=ev.quote,
                document_title=src.name if src else None,
                locator=locator,
                page_number=chunk.page_number if chunk else None,
            )
        )
    return [
        KnowledgeEdgeSchema(
            id=edge.id,
            source_key=f"{edge.source_kind}:{edge.source_id}",
            source_kind=edge.source_kind,
            source_id=edge.source_id,
            target_key=f"{edge.target_kind}:{edge.target_id}",
            target_kind=edge.target_kind,
            target_id=edge.target_id,
            relationship_type=edge.relationship_type,
            epistemic_category=edge.epistemic_category,
            review_status=edge.review_status,
            hypothesis_status=edge.hypothesis_status,
            confidence=float(edge.confidence) if edge.confidence is not None else None,
            rationale=edge.rationale,
            origin=edge.origin,
            analysis_id=edge.analysis_id,
            supersedes_edge_id=edge.supersedes_edge_id,
            reviewed_by_name=edge.reviewed_by_name,
            reviewed_at=edge.reviewed_at.astimezone(timezone.utc).isoformat() if edge.reviewed_at else None,
            review_note=edge.review_note,
            evidence=by_edge.get(edge.id, []),
        )
        for edge in edges
    ]


def create_manual_edge(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    payload: ManualEdgeCreateRequest,
) -> KnowledgeEdgeSchema:
    org = require_organization(db, auth=auth, organization_id=organization_id, allowed_roles=WRITE_ROLES)
    verify_node_exists(db, org.id, payload.source_kind, payload.source_id)
    verify_node_exists(db, org.id, payload.target_kind, payload.target_id)
    resolved_evidence = resolve_evidence_inputs(db, org.id, payload.evidence)
    edge = create_or_merge_edge(
        db,
        organization_id=org.id,
        source_kind=payload.source_kind,
        source_id=payload.source_id,
        target_kind=payload.target_kind,
        target_id=payload.target_id,
        relationship_type=payload.relationship_type,
        epistemic_category=payload.epistemic_category,
        review_status="approved",
        hypothesis_status=payload.hypothesis_status,
        rationale=payload.rationale,
        origin="human",
        actor_id=auth.user.id,
        actor_name=auth.user.full_name,
        evidence_items=resolved_evidence,
    )
    db.commit()
    return serialize_edges(db, org.id, [edge])[0]


def review_edge(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    edge_id: str,
    payload: EdgeReviewRequest,
) -> KnowledgeEdgeSchema:
    org = require_organization(db, auth=auth, organization_id=organization_id, allowed_roles=WRITE_ROLES)
    edge = db.scalar(
        select(KnowledgeEdge)
        .where(KnowledgeEdge.organization_id == org.id, KnowledgeEdge.id == edge_id)
        .with_for_update()
    )
    if edge is None:
        raise NotFoundError("Relationship not found in this workspace.")

    previous_status = edge.review_status
    next_status = {"approve": "approved", "reject": "rejected", "supersede": "superseded"}[payload.decision]
    if previous_status == "superseded" and next_status != "superseded":
        raise ValueError("Superseded relationships cannot be reopened directly; create a new link instead.")

    now = utc_now()
    edge.review_status = next_status
    if payload.hypothesis_status is not None:
        edge.hypothesis_status = payload.hypothesis_status
    elif payload.decision == "reject" and edge.hypothesis_status == "under_investigation":
        edge.hypothesis_status = "rejected"
    if payload.epistemic_category is not None:
        edge.epistemic_category = payload.epistemic_category
    elif payload.decision == "approve" and edge.relationship_type == "CAUSED_BY":
        edge.epistemic_category = "confirmed_explanation"
    edge.reviewed_by_id = auth.user.id
    edge.reviewed_by_name = auth.user.full_name
    edge.reviewed_at = now
    if payload.note:
        edge.review_note = payload.note

    # Keep linked cause_hypothesis entity metadata in sync if reviewing a causal hypothesis edge
    if edge.target_kind == "cause_hypothesis" and payload.hypothesis_status is not None:
        cause = db.scalar(
            select(Entity).where(Entity.organization_id == org.id, Entity.id == edge.target_id).with_for_update()
        )
        if cause is not None:
            meta = dict(cause.metadata_ or {})
            meta["assessmentStatus"] = payload.hypothesis_status
            if payload.epistemic_category:
                meta["epistemicCategory"] = payload.epistemic_category
            meta["reviewedBy"] = auth.user.full_name
            meta["reviewedAt"] = now.isoformat()
            cause.metadata_ = meta

    db.add(
        KnowledgeReviewEvent(
            organization_id=org.id,
            target_kind="edge",
            target_id=edge.id,
            action=payload.decision,
            previous_status=previous_status,
            new_status=next_status,
            note=payload.note or None,
            actor_id=auth.user.id,
            actor_name=auth.user.full_name,
            occurred_at=now,
        )
    )
    db.commit()
    return serialize_edges(db, org.id, [edge])[0]


def create_cause_hypothesis(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    payload: CauseHypothesisCreateRequest,
) -> dict:
    org = require_organization(db, auth=auth, organization_id=organization_id, allowed_roles=WRITE_ROLES)
    if payload.incident_id:
        verify_node_exists(db, org.id, "incident", payload.incident_id)
    resolved_evidence = resolve_evidence_inputs(db, org.id, payload.evidence)
    now = utc_now()
    entity = ensure_concept_entity(
        db,
        organization_id=org.id,
        kind="cause_hypothesis",
        name=payload.title,
        description=payload.description,
        department=payload.department,
        epistemic_category=payload.epistemic_category,
        assessment_status=payload.assessment_status,
    )
    meta = dict(entity.metadata_ or {})
    meta["epistemicCategory"] = payload.epistemic_category
    meta["assessmentStatus"] = payload.assessment_status
    meta["reviewedBy"] = auth.user.full_name
    meta["reviewedAt"] = now.isoformat()
    entity.metadata_ = meta

    edge = None
    if payload.incident_id:
        rel_type = "CAUSED_BY" if payload.epistemic_category == "confirmed_explanation" else "POSSIBLY_CAUSED_BY"
        edge = create_or_merge_edge(
            db,
            organization_id=org.id,
            source_kind="incident",
            source_id=payload.incident_id,
            target_kind="cause_hypothesis",
            target_id=entity.id,
            relationship_type=rel_type,
            epistemic_category=payload.epistemic_category,
            review_status="approved",
            hypothesis_status=payload.assessment_status,
            rationale=payload.description,
            origin="human",
            actor_id=auth.user.id,
            actor_name=auth.user.full_name,
            evidence_items=resolved_evidence,
        )
    db.add(
        KnowledgeReviewEvent(
            organization_id=org.id,
            target_kind="cause_hypothesis",
            target_id=entity.id,
            action="created",
            previous_status=None,
            new_status=payload.assessment_status,
            note=payload.description,
            actor_id=auth.user.id,
            actor_name=auth.user.full_name,
            occurred_at=now,
        )
    )
    db.commit()
    return {
        "id": entity.id,
        "title": entity.name,
        "description": entity.description,
        "department": entity.department,
        "epistemicCategory": meta["epistemicCategory"],
        "assessmentStatus": meta["assessmentStatus"],
        "edge": serialize_edges(db, org.id, [edge])[0] if edge else None,
    }


def review_cause_hypothesis(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    cause_id: str,
    payload: CauseHypothesisReviewRequest,
) -> dict:
    org = require_organization(db, auth=auth, organization_id=organization_id, allowed_roles=WRITE_ROLES)
    entity = db.scalar(
        select(Entity)
        .where(Entity.organization_id == org.id, Entity.type == "cause_hypothesis", Entity.id == cause_id)
        .with_for_update()
    )
    if entity is None:
        raise NotFoundError("Cause hypothesis not found in this workspace.")
    resolved_evidence = resolve_evidence_inputs(db, org.id, payload.evidence)
    now = utc_now()
    meta = dict(entity.metadata_ or {})
    prev_status = str(meta.get("assessmentStatus") or "under_investigation")
    next_category = payload.epistemic_category or str(meta.get("epistemicCategory") or "hypothesis")
    if payload.assessment_status == "supported" and payload.epistemic_category == "confirmed_explanation":
        next_category = "confirmed_explanation"
    meta["assessmentStatus"] = payload.assessment_status
    meta["epistemicCategory"] = next_category
    meta["reviewedBy"] = auth.user.full_name
    meta["reviewedAt"] = now.isoformat()
    if payload.note:
        meta["reviewNote"] = payload.note
    entity.metadata_ = meta

    linked_edges = db.scalars(
        select(KnowledgeEdge).where(
            KnowledgeEdge.organization_id == org.id,
            or_(
                and_(KnowledgeEdge.target_kind == "cause_hypothesis", KnowledgeEdge.target_id == cause_id),
                and_(KnowledgeEdge.source_kind == "cause_hypothesis", KnowledgeEdge.source_id == cause_id),
            ),
            KnowledgeEdge.review_status.in_(("pending_review", "approved")),
        )
    ).all()
    for edge in linked_edges:
        edge.hypothesis_status = payload.assessment_status
        if resolved_evidence:
            _attach_edge_evidence(db, org.id, edge.id, resolved_evidence)
        if next_category == "confirmed_explanation" and edge.relationship_type == "POSSIBLY_CAUSED_BY":
            edge.epistemic_category = "confirmed_explanation"

    db.add(
        KnowledgeReviewEvent(
            organization_id=org.id,
            target_kind="cause_hypothesis",
            target_id=entity.id,
            action="hypothesis_updated",
            previous_status=prev_status,
            new_status=payload.assessment_status,
            note=payload.note or None,
            actor_id=auth.user.id,
            actor_name=auth.user.full_name,
            occurred_at=now,
        )
    )
    db.commit()
    return {
        "id": entity.id,
        "title": entity.name,
        "description": entity.description,
        "epistemicCategory": next_category,
        "assessmentStatus": payload.assessment_status,
        "reviewedBy": auth.user.full_name,
        "reviewedAt": now.isoformat(),
    }


def reassess_incident(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    incident_id: str,
    payload: IncidentReassessmentCreateRequest,
) -> IncidentReassessmentSchema:
    """Record a separate institutional reassessment while preserving original incidents and decisions."""
    org = require_organization(db, auth=auth, organization_id=organization_id, allowed_roles=WRITE_ROLES)
    verify_node_exists(db, org.id, "incident", incident_id)
    if payload.cause_entity_id:
        verify_node_exists(db, org.id, "cause_hypothesis", payload.cause_entity_id)
    if payload.supersedes_reassessment_id:
        verify_node_exists(db, org.id, "reassessment", payload.supersedes_reassessment_id)
    resolved_evidence = resolve_evidence_inputs(db, org.id, payload.evidence)
    now = utc_now()
    reassessment = IncidentReassessment(
        id=f"reas-{uuid4().hex[:12]}",
        organization_id=org.id,
        incident_id=incident_id,
        supersedes_reassessment_id=payload.supersedes_reassessment_id,
        cause_entity_id=payload.cause_entity_id,
        previous_explanation=payload.previous_explanation,
        new_explanation=payload.new_explanation,
        epistemic_category=payload.epistemic_category,
        assessment_status=payload.assessment_status,
        rationale=payload.rationale,
        evidence_refs=[
            {k: v for k, v in item.items() if v is not None}
            for item in resolved_evidence
        ],
        approved_by_id=auth.user.id,
        approved_by_name=auth.user.full_name,
        approved_at=now,
        created_at=now,
    )
    db.add(reassessment)
    db.flush()

    if payload.supersedes_edge_id:
        old_edge = db.scalar(
            select(KnowledgeEdge)
            .where(KnowledgeEdge.organization_id == org.id, KnowledgeEdge.id == payload.supersedes_edge_id)
            .with_for_update()
        )
        if old_edge is None:
            raise NotFoundError("Superseded relationship not found in this workspace.")
        prev = old_edge.review_status
        old_edge.review_status = "superseded"
        old_edge.hypothesis_status = "superseded"
        old_edge.reviewed_by_id = auth.user.id
        old_edge.reviewed_by_name = auth.user.full_name
        old_edge.reviewed_at = now
        old_edge.review_note = payload.rationale
        db.add(
            KnowledgeReviewEvent(
                organization_id=org.id,
                target_kind="edge",
                target_id=old_edge.id,
                action="superseded",
                previous_status=prev,
                new_status="superseded",
                note=payload.rationale,
                actor_id=auth.user.id,
                actor_name=auth.user.full_name,
                occurred_at=now,
            )
        )

    if payload.supersedes_reassessment_id:
        create_or_merge_edge(
            db,
            organization_id=org.id,
            source_kind="reassessment",
            source_id=reassessment.id,
            target_kind="reassessment",
            target_id=payload.supersedes_reassessment_id,
            relationship_type="SUPERSEDES",
            epistemic_category=payload.epistemic_category,
            review_status="approved",
            rationale=payload.rationale,
            origin="human",
            actor_id=auth.user.id,
            actor_name=auth.user.full_name,
            evidence_items=resolved_evidence,
        )

    cause_entity = None
    if payload.cause_entity_id:
        cause_entity = db.scalar(
            select(Entity).where(Entity.organization_id == org.id, Entity.id == payload.cause_entity_id).with_for_update()
        )
    else:
        cause_entity = ensure_concept_entity(
            db,
            organization_id=org.id,
            kind="cause_hypothesis",
            name=payload.new_explanation[:120],
            description=payload.new_explanation,
            epistemic_category=payload.epistemic_category,
            assessment_status=payload.assessment_status,
        )
        reassessment.cause_entity_id = cause_entity.id

    if cause_entity is not None:
        meta = dict(cause_entity.metadata_ or {})
        prev_status = str(meta.get("assessmentStatus") or "under_investigation")
        meta["assessmentStatus"] = payload.assessment_status
        meta["epistemicCategory"] = payload.epistemic_category
        meta["reviewedBy"] = auth.user.full_name
        meta["reviewedAt"] = now.isoformat()
        cause_entity.metadata_ = meta
        rel_type = "CAUSED_BY" if payload.epistemic_category == "confirmed_explanation" else "POSSIBLY_CAUSED_BY"
        create_or_merge_edge(
            db,
            organization_id=org.id,
            source_kind="incident",
            source_id=incident_id,
            target_kind="cause_hypothesis",
            target_id=cause_entity.id,
            relationship_type=rel_type,
            epistemic_category=payload.epistemic_category,
            review_status="approved",
            hypothesis_status=payload.assessment_status,
            rationale=payload.rationale,
            origin="human",
            supersedes_edge_id=payload.supersedes_edge_id,
            actor_id=auth.user.id,
            actor_name=auth.user.full_name,
            evidence_items=resolved_evidence,
        )
        db.add(
            KnowledgeReviewEvent(
                organization_id=org.id,
                target_kind="cause_hypothesis",
                target_id=cause_entity.id,
                action="reassessed",
                previous_status=prev_status,
                new_status=payload.assessment_status,
                note=payload.rationale,
                actor_id=auth.user.id,
                actor_name=auth.user.full_name,
                occurred_at=now,
            )
        )

    db.commit()
    return _serialize_reassessment(reassessment)


def _serialize_reassessment(row: IncidentReassessment) -> IncidentReassessmentSchema:
    return IncidentReassessmentSchema(
        id=row.id,
        incident_id=row.incident_id,
        supersedes_reassessment_id=row.supersedes_reassessment_id,
        cause_entity_id=row.cause_entity_id,
        previous_explanation=row.previous_explanation,
        new_explanation=row.new_explanation,
        epistemic_category=row.epistemic_category,
        assessment_status=row.assessment_status,
        rationale=row.rationale,
        evidence_refs=row.evidence_refs or [],
        approved_by_name=row.approved_by_name,
        approved_at=row.approved_at.astimezone(timezone.utc).isoformat(),
    )


def serialize_incident_analysis(row: IncidentAnalysis) -> IncidentAnalysisSchema:
    return IncidentAnalysisSchema(
        id=row.id,
        incident_id=row.incident_id,
        status=row.status,
        provider=row.provider,
        model=row.model,
        prompt_version=row.prompt_version,
        summary=row.summary,
        analysis_data=row.analysis_data or {},
        error_message=row.error_message,
        started_at=row.started_at.astimezone(timezone.utc).isoformat(),
        completed_at=row.completed_at.astimezone(timezone.utc).isoformat() if row.completed_at else None,
    )


def get_incident_knowledge_detail(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    incident_id: str,
) -> IncidentKnowledgeDetailSchema:
    org = require_organization(db, auth=auth, organization_id=organization_id)
    verify_node_exists(db, org.id, "incident", incident_id)

    latest = db.scalar(
        select(IncidentAnalysis)
        .where(IncidentAnalysis.organization_id == org.id, IncidentAnalysis.incident_id == incident_id)
        .order_by(IncidentAnalysis.created_at.desc(), IncidentAnalysis.id.desc())
        .limit(1)
    )
    reassessments = db.scalars(
        select(IncidentReassessment)
        .where(IncidentReassessment.organization_id == org.id, IncidentReassessment.incident_id == incident_id)
        .order_by(IncidentReassessment.approved_at.desc(), IncidentReassessment.id.desc())
    ).all()
    edges = db.scalars(
        select(KnowledgeEdge)
        .where(
            KnowledgeEdge.organization_id == org.id,
            or_(
                and_(KnowledgeEdge.source_kind == "incident", KnowledgeEdge.source_id == incident_id),
                and_(KnowledgeEdge.target_kind == "incident", KnowledgeEdge.target_id == incident_id),
            ),
        )
        .order_by(KnowledgeEdge.created_at.desc(), KnowledgeEdge.id)
    ).all()

    edge_ids = [edge.id for edge in edges]
    cause_ids = [edge.target_id for edge in edges if edge.target_kind == "cause_hypothesis"]
    events = []
    if edge_ids or cause_ids:
        events = db.scalars(
            select(KnowledgeReviewEvent)
            .where(
                KnowledgeReviewEvent.organization_id == org.id,
                or_(
                    and_(KnowledgeReviewEvent.target_kind == "edge", KnowledgeReviewEvent.target_id.in_(edge_ids))
                    if edge_ids
                    else False,
                    and_(
                        KnowledgeReviewEvent.target_kind == "cause_hypothesis",
                        KnowledgeReviewEvent.target_id.in_(cause_ids),
                    )
                    if cause_ids
                    else False,
                ),
            )
            .order_by(KnowledgeReviewEvent.occurred_at.desc(), KnowledgeReviewEvent.id.desc())
            .limit(50)
        ).all()

    return IncidentKnowledgeDetailSchema(
        incident_id=incident_id,
        latest_analysis=serialize_incident_analysis(latest) if latest else None,
        reassessments=[_serialize_reassessment(row) for row in reassessments],
        edges=serialize_edges(db, org.id, edges),
        review_events=[
            KnowledgeReviewEventSchema(
                id=ev.id,
                target_kind=ev.target_kind,
                target_id=ev.target_id,
                action=ev.action,
                previous_status=ev.previous_status,
                new_status=ev.new_status,
                note=ev.note,
                actor_name=ev.actor_name,
                occurred_at=ev.occurred_at.astimezone(timezone.utc).isoformat(),
            )
            for ev in events
        ],
    )
