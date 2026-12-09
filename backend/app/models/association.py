"""Association and provenance evidence ORM models."""

from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Identity,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, utc_now


class EvidenceRole(StrEnum):
    """Semantic role of a source citation relative to a relationship or insight."""

    SUPPORTS = "supports"
    CHALLENGES = "challenges"
    CONTEXTUAL = "contextual"


class AvailabilityStatus(StrEnum):
    """Whether the cited source evidence is actually retrievable."""

    AVAILABLE = "available"
    UNAVAILABLE = "unavailable"


class EvidenceClassification(StrEnum):
    """Epistemic classification of a historical claim or analytical link."""

    DOCUMENTED_FACT = "documented_fact"
    INVESTIGATION_FINDING = "investigation_finding"
    FORMAL_RECOMMENDATION = "formal_recommendation"
    DOCUMENTED_IMPLEMENTATION = "documented_implementation"
    ANALYST_SYNTHESIS = "analyst_synthesis"
    UNKNOWN = "unknown"


EVIDENCE_CLASSIFICATION_CHECK = (
    "evidence_classification IN ('documented_fact', 'investigation_finding', "
    "'formal_recommendation', 'documented_implementation', 'analyst_synthesis', 'unknown')"
)


class RelationshipEvidence(Base):
    """Provenance link connecting a Relationship edge to a Source / SourceChunk."""

    __tablename__ = "relationship_evidence"
    __table_args__ = (
        UniqueConstraint(
            "relationship_id",
            "source_id",
            "evidence_role",
            name="uq_rel_evidence_rel_src_role",
        ),
        CheckConstraint(
            "evidence_role IN ('supports', 'challenges', 'contextual')",
            name="evidence_role_valid",
        ),
        CheckConstraint(
            "availability_status IN ('available', 'unavailable')",
            name="availability_status_valid",
        ),
        CheckConstraint(
            EVIDENCE_CLASSIFICATION_CHECK,
            name="rel_evidence_classification_valid",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    relationship_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("relationships.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    source_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("sources.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    source_chunk_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("source_chunks.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    evidence_role: Mapped[str] = mapped_column(String(32), nullable=False)
    page_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    excerpt: Mapped[str | None] = mapped_column(Text, nullable=True)
    availability_status: Mapped[str] = mapped_column(
        String(32),
        default=AvailabilityStatus.AVAILABLE.value,
        nullable=False,
    )
    evidence_classification: Mapped[str] = mapped_column(
        String(64),
        default=EvidenceClassification.UNKNOWN.value,
        nullable=False,
    )
    metadata_: Mapped[dict[str, Any]] = mapped_column(
        "metadata",
        JSONB,
        default=dict,
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )


class EventEntity(Base):
    """Many-to-many link associating an organizational Event with participating Entities."""

    __tablename__ = "event_entities"

    event_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("events.id", ondelete="CASCADE"),
        primary_key=True,
    )
    entity_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("entities.id", ondelete="CASCADE"),
        primary_key=True,
    )
    role: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )


class InsightEvidence(Base):
    """Provenance link connecting a MemoryInsight to supporting/challenging Sources."""

    __tablename__ = "insight_evidence"
    __table_args__ = (
        Index("ix_insight_evidence_organization_id", "organization_id", "source_id"),
        ForeignKeyConstraint(
            ["organization_id", "insight_id"], ["memory_insights.organization_id", "memory_insights.id"],
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "source_id"], ["sources.organization_id", "sources.id"], ondelete="CASCADE",
        ),
        ForeignKeyConstraint(["source_id", "source_chunk_id"], ["source_chunks.source_id", "source_chunks.id"]),
        UniqueConstraint(
            "insight_id", "source_id", "source_chunk_id", "evidence_role",
            name="uq_insight_evidence_passage_role", postgresql_nulls_not_distinct=True,
        ),
        CheckConstraint(
            "evidence_role IN ('supports', 'challenges', 'contextual')",
            name="evidence_role_valid",
        ),
        CheckConstraint(
            EVIDENCE_CLASSIFICATION_CHECK,
            name="insight_evidence_classification_valid",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(), primary_key=True)
    organization_id: Mapped[str] = mapped_column(String(64), nullable=False)
    insight_id: Mapped[str] = mapped_column(String(64), nullable=False)
    source_id: Mapped[str] = mapped_column(String(64), nullable=False)
    source_chunk_id: Mapped[int | None] = mapped_column(Integer, index=True)
    evidence_role: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
    )
    page_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    excerpt: Mapped[str | None] = mapped_column(Text, nullable=True)
    evidence_classification: Mapped[str] = mapped_column(
        String(64),
        default=EvidenceClassification.UNKNOWN.value,
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )
