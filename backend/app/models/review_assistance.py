"""One-use, time-limited approvals for external review requests."""

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, ForeignKeyConstraint, Index, Integer, String
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class ReviewAssistance(Base):
    __tablename__ = "review_assistance_requests"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "review_id"], ["decision_reviews.organization_id", "decision_reviews.id"],
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "version_id"], ["decision_versions.organization_id", "decision_versions.id"],
            ondelete="CASCADE",
        ),
        Index("ix_review_assistance_usage", "organization_id", "used_at"),
        Index("ix_review_assistance_expiry", "organization_id", "expires_at"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[str] = mapped_column(String(64))
    review_id: Mapped[str] = mapped_column(String(64))
    version_id: Mapped[str] = mapped_column(String(64))
    actor_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    passage_ids: Mapped[list[int]] = mapped_column(ARRAY(Integer))
    payload_digest: Mapped[str] = mapped_column(String(64))
    model: Mapped[str] = mapped_column(String(128))
    consent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
