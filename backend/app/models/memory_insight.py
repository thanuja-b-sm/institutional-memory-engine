"""MemoryInsight ORM model for assumption drift and organizational intelligence."""

from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Any

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.association import EVIDENCE_CLASSIFICATION_CHECK, EvidenceClassification
from app.models.base import Base, TimestampMixin


class InsightStatus(StrEnum):
    """Human review workflow status for a detected memory insight."""

    OPEN = "open"
    MONITORING = "monitoring"
    REVIEWED = "reviewed"


class InsightSeverity(StrEnum):
    """Impact severity level of a memory insight."""

    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"


class MemoryInsight(TimestampMixin, Base):
    """Detected assumption drift, policy misalignment, or dependency risk."""

    __tablename__ = "memory_insights"
    __table_args__ = (
        UniqueConstraint("organization_id", "id"),
        CheckConstraint(
            "status IN ('open', 'monitoring', 'reviewed')",
            name="status_valid",
        ),
        CheckConstraint(
            "severity IN ('high', 'medium', 'low')",
            name="severity_valid",
        ),
        CheckConstraint(
            "confidence IS NULL OR (confidence >= 0 AND confidence <= 1)",
            name="confidence_range",
        ),
        CheckConstraint(
            EVIDENCE_CLASSIFICATION_CHECK,
            name="memory_insight_classification_valid",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    evidence_classification: Mapped[str] = mapped_column(
        String(64),
        default=EvidenceClassification.ANALYST_SYNTHESIS.value,
        nullable=False,
    )
    status: Mapped[str] = mapped_column(
        String(32),
        default=InsightStatus.OPEN.value,
        nullable=False,
        index=True,
    )
    severity: Mapped[str] = mapped_column(
        String(32),
        default=InsightSeverity.MEDIUM.value,
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    confidence: Mapped[Decimal | None] = mapped_column(Numeric(4, 3), nullable=True)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    metadata_: Mapped[dict[str, Any]] = mapped_column(
        "metadata",
        JSONB,
        default=dict,
        nullable=False,
    )
