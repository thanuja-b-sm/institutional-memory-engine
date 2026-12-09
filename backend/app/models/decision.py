"""Workspace decision records, review snapshots, and passage links."""

from datetime import datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint, Computed, DateTime, ForeignKey, ForeignKeyConstraint, Index,
    Integer, String, Text, UniqueConstraint, text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, TSVECTOR
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


def decision_search_vector(column: str, *, approved: bool = False) -> Computed:
    fields = ("title", "rationale", "scope", "assumptions", "authority", "review_condition")
    if approved:
        fields += ("alternatives", "owner", "department", "contributors", "exclusions",
                   "expected_outcome", "observed_outcome")
    document = " || ' ' || ".join(f"coalesce({column}->>'{field}', '')" for field in fields)
    return Computed(f"to_tsvector('simple'::regconfig, {document})", persisted=True)


class Decision(TimestampMixin, Base):
    __tablename__ = "decisions"
    __table_args__ = (
        UniqueConstraint("organization_id", "id"),
        CheckConstraint(
            "terminal_status IS NULL OR (terminal_status IN ('expired', 'revoked') AND active_version_id IS NOT NULL)",
            name="terminal_status_consistent",
        ),
        ForeignKeyConstraint(
            ["organization_id", "id", "active_version_id"],
            ["decision_versions.organization_id", "decision_versions.decision_id", "decision_versions.id"],
            name="fk_decisions_active_version", use_alter=True,
        ),
        Index("ix_decisions_workspace_updated", "organization_id", "updated_at", "id"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"))
    active_version_id: Mapped[str | None] = mapped_column(String(64))
    terminal_status: Mapped[str | None] = mapped_column(String(12))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class DecisionArchiveEvent(Base):
    __tablename__ = "decision_archive_events"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "decision_id"], ["decisions.organization_id", "decisions.id"],
            ondelete="CASCADE",
        ),
        Index("ix_decision_archive_events_history", "organization_id", "decision_id", "occurred_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    organization_id: Mapped[str] = mapped_column(String(64))
    decision_id: Mapped[str] = mapped_column(String(64))
    actor_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    actor_name: Mapped[str] = mapped_column(String(255))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    archived: Mapped[bool]


class Incident(TimestampMixin, Base):
    __tablename__ = "incidents"
    __table_args__ = (
        UniqueConstraint("organization_id", "id"),
        Index("ix_incidents_workspace_occurred", "organization_id", "occurred_at", "id"),
        Index("ix_incidents_search", "search_vector", postgresql_using="gin"),
        Index("ix_incidents_identifiers", "identifier_keys", postgresql_using="gin"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(255))
    description: Mapped[str] = mapped_column(Text)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    identifiers: Mapped[list[dict[str, str]]] = mapped_column(JSONB)
    identifier_keys: Mapped[list[str]] = mapped_column(ARRAY(String))
    search_vector: Mapped[str] = mapped_column(TSVECTOR, Computed(
        "to_tsvector('simple'::regconfig, title || ' ' || description)", persisted=True,
    ))


class DecisionVersion(TimestampMixin, Base):
    __tablename__ = "decision_versions"
    __table_args__ = (
        UniqueConstraint("organization_id", "decision_id", "id", name="uq_decision_versions_parent"),
        UniqueConstraint("organization_id", "id"),
        UniqueConstraint("decision_id", "number"),
        ForeignKeyConstraint(
            ["organization_id", "decision_id"], ["decisions.organization_id", "decisions.id"],
            ondelete="CASCADE",
        ),
        Index("ix_decision_versions_search", "search_vector", postgresql_using="gin"),
        Index("ix_decision_versions_identifiers", "identifier_keys", postgresql_using="gin"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[str] = mapped_column(String(64))
    decision_id: Mapped[str] = mapped_column(String(64))
    number: Mapped[int] = mapped_column(Integer)
    fields: Mapped[dict[str, Any]] = mapped_column(JSONB)
    identifier_keys: Mapped[list[str]] = mapped_column(ARRAY(String))
    search_vector: Mapped[str] = mapped_column(TSVECTOR, decision_search_vector("fields", approved=True))


class DecisionReview(TimestampMixin, Base):
    __tablename__ = "decision_reviews"
    __table_args__ = (
        UniqueConstraint("organization_id", "id"),
        ForeignKeyConstraint(
            ["organization_id", "decision_id"], ["decisions.organization_id", "decisions.id"],
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "incident_id"], ["incidents.organization_id", "incidents.id"],
        ),
        ForeignKeyConstraint(
            ["organization_id", "decision_id", "base_version_id"],
            ["decision_versions.organization_id", "decision_versions.decision_id", "decision_versions.id"],
            name="fk_decision_reviews_base_version",
        ),
        ForeignKeyConstraint(
            ["organization_id", "decision_id", "approved_version_id"],
            ["decision_versions.organization_id", "decision_versions.decision_id", "decision_versions.id"],
            name="fk_decision_reviews_approved_version",
        ),
        CheckConstraint(
            "(outcome IS NULL AND closed_at IS NULL AND reason IS NULL AND reviewer_name IS NULL "
            "AND approved_version_id IS NULL) OR (closed_at IS NOT NULL AND reason IS NOT NULL "
            "AND reviewer_name IS NOT NULL AND ((outcome IN ('approve', 'revise') "
            "AND approved_version_id IS NOT NULL) OR (outcome IN ('reaffirm', 'defer', 'expire', 'revoke') "
            "AND approved_version_id IS NULL)) AND outcome IS NOT NULL)",
            name="outcome_consistent",
        ),
        Index("ix_decision_reviews_one_open", "decision_id", unique=True, postgresql_where=text("closed_at IS NULL")),
        Index("ix_decision_reviews_decision", "organization_id", "decision_id", "created_at"),
        Index("ix_decision_reviews_incident", "organization_id", "incident_id"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[str] = mapped_column(String(64))
    decision_id: Mapped[str] = mapped_column(String(64))
    incident_id: Mapped[str | None] = mapped_column(String(64))
    base_version_id: Mapped[str | None] = mapped_column(String(64))
    approved_version_id: Mapped[str | None] = mapped_column(String(64))
    draft: Mapped[dict[str, Any]] = mapped_column(JSONB)
    draft_identifier_keys: Mapped[list[str]] = mapped_column(ARRAY(String), default=list)
    draft_search_vector: Mapped[str] = mapped_column(TSVECTOR, decision_search_vector("draft"))
    revision: Mapped[int] = mapped_column(Integer, default=1)
    outcome: Mapped[str | None] = mapped_column(String(12))
    reason: Mapped[str | None] = mapped_column(Text)
    reviewer_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    reviewer_name: Mapped[str | None] = mapped_column(String(255))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class DecisionCitation(Base):
    __tablename__ = "decision_citations"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "incident_id"], ["incidents.organization_id", "incidents.id"], ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "review_id"], ["decision_reviews.organization_id", "decision_reviews.id"],
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["organization_id", "version_id"], ["decision_versions.organization_id", "decision_versions.id"],
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(["organization_id", "source_id"], ["sources.organization_id", "sources.id"]),
        ForeignKeyConstraint(["source_id", "passage_id"], ["source_chunks.source_id", "source_chunks.id"]),
        CheckConstraint("num_nonnulls(incident_id, review_id, version_id) = 1", name="one_owner"),
        UniqueConstraint(
            "incident_id", "review_id", "version_id", "passage_id", postgresql_nulls_not_distinct=True,
        ),
        Index("ix_decision_citations_review", "organization_id", "review_id"),
        Index("ix_decision_citations_version", "organization_id", "version_id"),
        Index("ix_decision_citations_incident", "organization_id", "incident_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    organization_id: Mapped[str] = mapped_column(String(64))
    source_id: Mapped[str] = mapped_column(String(64))
    passage_id: Mapped[int] = mapped_column(Integer)
    incident_id: Mapped[str | None] = mapped_column(String(64))
    review_id: Mapped[str | None] = mapped_column(String(64))
    version_id: Mapped[str | None] = mapped_column(String(64))
