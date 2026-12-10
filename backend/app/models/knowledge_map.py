"""Knowledge Map edges, evidence links, incident analyses, reassessments, and review audit."""

from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Identity,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, utc_now

KNOWLEDGE_NODE_KINDS = (
    "incident",
    "finding",
    "decision",
    "cause_hypothesis",
    "source",
    "passage",
    "department",
    "responsibility",
    "action",
    "outcome",
    "reassessment",
)

KNOWLEDGE_RELATIONSHIP_TYPES = (
    "INCIDENT_SIMILAR_TO",
    "SUPPORTED_BY",
    "CONTRADICTED_BY",
    "POSSIBLY_CAUSED_BY",
    "CAUSED_BY",
    "ADDRESSED_BY",
    "JUSTIFIED_BY",
    "RESPONSIBLE_FOR",
    "OWNED_BY",
    "RESULTED_IN",
    "SUPERSEDES",
    "RELATED_TO",
)

EPISTEMIC_CATEGORIES = (
    "observed_fact",
    "hypothesis",
    "confirmed_explanation",
)

EDGE_REVIEW_STATUSES = (
    "pending_review",
    "approved",
    "rejected",
    "superseded",
)

HYPOTHESIS_STATUSES = (
    "under_investigation",
    "supported",
    "rejected",
    "inconclusive",
    "superseded",
)

_NODE_KIND_SQL = ", ".join(f"'{k}'" for k in KNOWLEDGE_NODE_KINDS)
_REL_TYPE_SQL = ", ".join(f"'{t}'" for t in KNOWLEDGE_RELATIONSHIP_TYPES)
_EPISTEMIC_SQL = ", ".join(f"'{c}'" for c in EPISTEMIC_CATEGORIES)
_EDGE_STATUS_SQL = ", ".join(f"'{s}'" for s in EDGE_REVIEW_STATUSES)
_HYPOTHESIS_SQL = ", ".join(f"'{s}'" for s in HYPOTHESIS_STATUSES)


class IncidentAnalysis(TimestampMixin, Base):
    """Persisted AI historical comparison run for a specific workspace incident."""

    __tablename__ = "incident_analyses"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "incident_id"],
            ["incidents.organization_id", "incidents.id"],
            ondelete="CASCADE",
        ),
        CheckConstraint(
            "status IN ('running', 'completed', 'partial', 'failed')",
            name="status_valid",
        ),
        Index(
            "ix_incident_analyses_incident_created",
            "organization_id",
            "incident_id",
            "created_at",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[str] = mapped_column(String(64), nullable=False)
    incident_id: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    provider: Mapped[str] = mapped_column(String(32), nullable=False)
    model: Mapped[str] = mapped_column(String(128), nullable=False)
    prompt_version: Mapped[str] = mapped_column(String(40), nullable=False)
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    analysis_data: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, nullable=False)
    context_digest: Mapped[str | None] = mapped_column(String(64), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class KnowledgeEdge(TimestampMixin, Base):
    """Reviewable directional relationship connecting IME records and graph concepts."""

    __tablename__ = "knowledge_edges"
    __table_args__ = (
        CheckConstraint(f"source_kind IN ({_NODE_KIND_SQL})", name="source_kind_valid"),
        CheckConstraint(f"target_kind IN ({_NODE_KIND_SQL})", name="target_kind_valid"),
        CheckConstraint(f"relationship_type IN ({_REL_TYPE_SQL})", name="relationship_type_valid"),
        CheckConstraint(f"epistemic_category IN ({_EPISTEMIC_SQL})", name="epistemic_category_valid"),
        CheckConstraint(f"review_status IN ({_EDGE_STATUS_SQL})", name="review_status_valid"),
        CheckConstraint(
            f"hypothesis_status IS NULL OR hypothesis_status IN ({_HYPOTHESIS_SQL})",
            name="hypothesis_status_valid",
        ),
        CheckConstraint(
            "confidence IS NULL OR (confidence >= 0 AND confidence <= 1)",
            name="confidence_range",
        ),
        CheckConstraint("origin IN ('ai', 'human')", name="origin_valid"),
        Index(
            "uq_knowledge_edges_active_link",
            "organization_id",
            "source_kind",
            "source_id",
            "target_kind",
            "target_id",
            "relationship_type",
            unique=True,
            postgresql_where=text("review_status IN ('pending_review', 'approved')"),
        ),
        Index("ix_knowledge_edges_org_source", "organization_id", "source_kind", "source_id"),
        Index("ix_knowledge_edges_org_target", "organization_id", "target_kind", "target_id"),
        Index("ix_knowledge_edges_org_status", "organization_id", "review_status"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False,
    )
    source_kind: Mapped[str] = mapped_column(String(32), nullable=False)
    source_id: Mapped[str] = mapped_column(String(64), nullable=False)
    target_kind: Mapped[str] = mapped_column(String(32), nullable=False)
    target_id: Mapped[str] = mapped_column(String(64), nullable=False)
    relationship_type: Mapped[str] = mapped_column(String(48), nullable=False)
    epistemic_category: Mapped[str] = mapped_column(String(32), default="hypothesis", nullable=False)
    review_status: Mapped[str] = mapped_column(String(24), default="pending_review", nullable=False)
    hypothesis_status: Mapped[str | None] = mapped_column(String(24), nullable=True)
    confidence: Mapped[Decimal | None] = mapped_column(Numeric(4, 3), nullable=True)
    rationale: Mapped[str | None] = mapped_column(Text, nullable=True)
    origin: Mapped[str] = mapped_column(String(16), default="human", nullable=False)
    analysis_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("incident_analyses.id", ondelete="SET NULL"), nullable=True,
    )
    supersedes_edge_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("knowledge_edges.id", ondelete="SET NULL"), nullable=True,
    )
    reviewed_by_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="SET NULL"), nullable=True,
    )
    reviewed_by_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    review_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    metadata_: Mapped[dict[str, Any]] = mapped_column("metadata", JSONB, default=dict, nullable=False)


class KnowledgeEdgeEvidence(Base):
    """Provenance citation attaching supporting, contradicting, or contextual evidence to an edge."""

    __tablename__ = "knowledge_edge_evidence"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "source_id"], ["sources.organization_id", "sources.id"], ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["source_id", "source_chunk_id"], ["source_chunks.source_id", "source_chunks.id"], ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "incident_id"], ["incidents.organization_id", "incidents.id"], ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "decision_version_id"],
            ["decision_versions.organization_id", "decision_versions.id"],
            ondelete="CASCADE",
        ),
        CheckConstraint("evidence_role IN ('supports', 'challenges', 'contextual')", name="evidence_role_valid"),
        CheckConstraint("source_chunk_id IS NULL OR source_id IS NOT NULL", name="passage_requires_source"),
        CheckConstraint(
            "num_nonnulls(source_id, incident_id, decision_version_id) >= 1",
            name="evidence_target_present",
        ),
        Index("ix_knowledge_edge_evidence_edge", "edge_id"),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(), primary_key=True)
    organization_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False,
    )
    edge_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("knowledge_edges.id", ondelete="CASCADE"), nullable=False,
    )
    evidence_role: Mapped[str] = mapped_column(String(24), default="supports", nullable=False)
    source_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    source_chunk_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    incident_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    decision_version_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    quote: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class IncidentReassessment(Base):
    """Separate institutional reassessment record preserving original findings and decisions."""

    __tablename__ = "incident_reassessments"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "incident_id"],
            ["incidents.organization_id", "incidents.id"],
            ondelete="CASCADE",
        ),
        CheckConstraint(
            "epistemic_category IN ('hypothesis', 'confirmed_explanation')",
            name="epistemic_category_valid",
        ),
        CheckConstraint(f"assessment_status IN ({_HYPOTHESIS_SQL})", name="assessment_status_valid"),
        Index(
            "ix_incident_reassessments_incident_approved",
            "organization_id",
            "incident_id",
            "approved_at",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[str] = mapped_column(String(64), nullable=False)
    incident_id: Mapped[str] = mapped_column(String(64), nullable=False)
    supersedes_reassessment_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("incident_reassessments.id", ondelete="SET NULL"), nullable=True,
    )
    cause_entity_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("entities.id", ondelete="SET NULL"), nullable=True,
    )
    previous_explanation: Mapped[str | None] = mapped_column(Text, nullable=True)
    new_explanation: Mapped[str] = mapped_column(Text, nullable=False)
    epistemic_category: Mapped[str] = mapped_column(String(32), default="hypothesis", nullable=False)
    assessment_status: Mapped[str] = mapped_column(String(24), default="supported", nullable=False)
    rationale: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_refs: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list, nullable=False)
    approved_by_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="SET NULL"), nullable=True,
    )
    approved_by_name: Mapped[str] = mapped_column(String(255), nullable=False)
    approved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class KnowledgeReviewEvent(Base):
    """Immutable audit log of human review actions on knowledge edges and cause hypotheses."""

    __tablename__ = "knowledge_review_events"
    __table_args__ = (
        CheckConstraint("target_kind IN ('edge', 'cause_hypothesis')", name="target_kind_valid"),
        Index(
            "ix_knowledge_review_events_target",
            "organization_id",
            "target_kind",
            "target_id",
            "occurred_at",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(), primary_key=True)
    organization_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False,
    )
    target_kind: Mapped[str] = mapped_column(String(24), nullable=False)
    target_id: Mapped[str] = mapped_column(String(64), nullable=False)
    action: Mapped[str] = mapped_column(String(32), nullable=False)
    previous_status: Mapped[str | None] = mapped_column(String(24), nullable=True)
    new_status: Mapped[str] = mapped_column(String(24), nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    actor_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="SET NULL"), nullable=True,
    )
    actor_name: Mapped[str] = mapped_column(String(255), nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
