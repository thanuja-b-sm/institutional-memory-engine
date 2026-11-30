"""Relationship ORM model with separate verification and evidence states."""

from decimal import Decimal
from enum import StrEnum
from typing import Any

from sqlalchemy import CheckConstraint, ForeignKey, Numeric, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class ReviewStatus(StrEnum):
    """Human/curation verification status of a knowledge graph edge."""

    PROPOSED = "proposed"
    VERIFIED = "verified"
    REJECTED = "rejected"


class EvidenceStatus(StrEnum):
    """Availability status of supporting source evidence for a relationship."""

    SUPPORTED = "supported"
    MISSING = "missing"
    UNAVAILABLE = "unavailable"


class Relationship(TimestampMixin, Base):
    """Directional knowledge graph edge connecting two organizational entities."""

    __tablename__ = "relationships"
    __table_args__ = (
        UniqueConstraint(
            "organization_id",
            "source_entity_id",
            "target_entity_id",
            "type",
            name="uq_relationships_org_src_tgt_type",
        ),
        CheckConstraint(
            "review_status IN ('proposed', 'verified', 'rejected')",
            name="review_status_valid",
        ),
        CheckConstraint(
            "evidence_status IN ('supported', 'missing', 'unavailable')",
            name="evidence_status_valid",
        ),
        CheckConstraint(
            "confidence IS NULL OR (confidence >= 0 AND confidence <= 1)",
            name="confidence_range",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    source_entity_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("entities.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    target_entity_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("entities.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    review_status: Mapped[str] = mapped_column(
        String(32),
        default=ReviewStatus.PROPOSED.value,
        nullable=False,
    )
    evidence_status: Mapped[str] = mapped_column(
        String(32),
        default=EvidenceStatus.MISSING.value,
        nullable=False,
    )
    confidence: Mapped[Decimal | None] = mapped_column(Numeric(4, 3), nullable=True)
    metadata_: Mapped[dict[str, Any]] = mapped_column(
        "metadata",
        JSONB,
        default=dict,
        nullable=False,
    )
