"""Organizational Timeline initiatives, activities/milestones, assignments, dependencies, and history."""

from datetime import datetime
from typing import Any

from sqlalchemy import (
    Boolean,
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
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, utc_now

TIMELINE_ITEM_KINDS = (
    "activity",
    "milestone",
    "review",
    "outcome",
    "deadline",
    "event",
)

TIMELINE_PRIORITIES = ("low", "medium", "high", "critical")

TIMELINE_STATUSES = (
    "draft",
    "pending_approval",
    "approved",
    "planned",
    "in_progress",
    "at_risk",
    "blocked",
    "on_hold",
    "completed",
    "cancelled",
)

TIMELINE_REVIEW_STATES = ("pending_review", "approved", "rejected")

DATE_PRECISIONS = ("exact", "month", "quarter", "year", "approximate", "unknown")

RESPONSIBILITY_ROLES = (
    "planned_by",
    "approved_by",
    "accountable_owner",
    "responsible_person",
    "responsible_team",
    "execution_lead",
    "contributor",
)

DEPENDENCY_TYPES = ("depends_on", "blocks", "related_to")

_KIND_SQL = ", ".join(f"'{v}'" for v in TIMELINE_ITEM_KINDS)
_PRIORITY_SQL = ", ".join(f"'{v}'" for v in TIMELINE_PRIORITIES)
_STATUS_SQL = ", ".join(f"'{v}'" for v in TIMELINE_STATUSES)
_REVIEW_SQL = ", ".join(f"'{v}'" for v in TIMELINE_REVIEW_STATES)
_PRECISION_SQL = ", ".join(f"'{v}'" for v in DATE_PRECISIONS)
_ROLE_SQL = ", ".join(f"'{v}'" for v in RESPONSIBILITY_ROLES)
_DEP_SQL = ", ".join(f"'{v}'" for v in DEPENDENCY_TYPES)


class Initiative(TimestampMixin, Base):
    """Larger organizational programme grouping related activities, milestones, decisions, and incidents."""

    __tablename__ = "initiatives"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_initiatives_org_id"),
        CheckConstraint(f"priority IN ({_PRIORITY_SQL})", name="priority_valid"),
        CheckConstraint(f"status IN ({_STATUS_SQL})", name="status_valid"),
        CheckConstraint(f"review_state IN ({_REVIEW_SQL})", name="review_state_valid"),
        CheckConstraint(f"date_precision IN ({_PRECISION_SQL})", name="date_precision_valid"),
        CheckConstraint("origin IN ('human', 'ai')", name="origin_valid"),
        Index("ix_initiatives_org_status", "organization_id", "status", "planned_end"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False,
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    objectives: Mapped[str] = mapped_column(Text, default="", nullable=False)
    priority: Mapped[str] = mapped_column(String(16), default="medium", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="planned", nullable=False)
    review_state: Mapped[str] = mapped_column(String(24), default="approved", nullable=False)
    origin: Mapped[str] = mapped_column(String(16), default="human", nullable=False)

    planned_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    planned_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revised_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    actual_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    actual_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    date_precision: Mapped[str] = mapped_column(String(20), default="exact", nullable=False)
    period_label: Mapped[str | None] = mapped_column(String(120), nullable=True)
    delay_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    expected_outcome: Mapped[str] = mapped_column(Text, default="", nullable=False)
    actual_outcome: Mapped[str | None] = mapped_column(Text, nullable=True)

    owner_user_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="SET NULL"), nullable=True,
    )
    owner_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    planned_by_user_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="SET NULL"), nullable=True,
    )
    planned_by_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    approved_by_user_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="SET NULL"), nullable=True,
    )
    approved_by_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    teams: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)
    related_records: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list, nullable=False)
    evidence_refs: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list, nullable=False)


class TimelineItem(TimestampMixin, Base):
    """Planned, ongoing, milestone, review, or outcome commitment on the Organizational Timeline."""

    __tablename__ = "timeline_items"
    __table_args__ = (
        UniqueConstraint("organization_id", "id", name="uq_timeline_items_org_id"),
        ForeignKeyConstraint(
            ["organization_id", "initiative_id"],
            ["initiatives.organization_id", "initiatives.id"],
            ondelete="SET NULL",
            name="fk_timeline_items_initiative",
        ),
        CheckConstraint(f"item_kind IN ({_KIND_SQL})", name="item_kind_valid"),
        CheckConstraint(f"priority IN ({_PRIORITY_SQL})", name="priority_valid"),
        CheckConstraint(f"status IN ({_STATUS_SQL})", name="status_valid"),
        CheckConstraint(f"review_state IN ({_REVIEW_SQL})", name="review_state_valid"),
        CheckConstraint(f"date_precision IN ({_PRECISION_SQL})", name="date_precision_valid"),
        CheckConstraint("origin IN ('human', 'ai')", name="origin_valid"),
        Index("ix_timeline_items_org_dates", "organization_id", "planned_start", "planned_end"),
        Index("ix_timeline_items_org_status", "organization_id", "status", "review_state"),
        Index("ix_timeline_items_initiative", "organization_id", "initiative_id"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False,
    )
    initiative_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    item_kind: Mapped[str] = mapped_column(String(24), default="activity", nullable=False)
    activity_type: Mapped[str] = mapped_column(String(64), default="general", nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    priority: Mapped[str] = mapped_column(String(16), default="medium", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="planned", nullable=False)
    review_state: Mapped[str] = mapped_column(String(24), default="approved", nullable=False)
    origin: Mapped[str] = mapped_column(String(16), default="human", nullable=False)

    planned_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    planned_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revised_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revised_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revision_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    actual_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    actual_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    date_precision: Mapped[str] = mapped_column(String(20), default="exact", nullable=False)
    period_label: Mapped[str | None] = mapped_column(String(120), nullable=True)
    delay_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    expected_outcome: Mapped[str] = mapped_column(Text, default="", nullable=False)
    success_criteria: Mapped[str] = mapped_column(Text, default="", nullable=False)
    actual_outcome: Mapped[str | None] = mapped_column(Text, nullable=True)

    related_incident_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    related_decision_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    related_finding_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    evidence_refs: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list, nullable=False)
    metadata_: Mapped[dict[str, Any]] = mapped_column("metadata", JSONB, default=dict, nullable=False)


class TimelineAssignment(Base):
    """Multi-role responsibility record preserving historical reassignments."""

    __tablename__ = "timeline_assignments"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "timeline_item_id"],
            ["timeline_items.organization_id", "timeline_items.id"],
            ondelete="CASCADE",
            name="fk_timeline_assignments_item",
        ),
        ForeignKeyConstraint(
            ["organization_id", "initiative_id"],
            ["initiatives.organization_id", "initiatives.id"],
            ondelete="CASCADE",
            name="fk_timeline_assignments_initiative",
        ),
        CheckConstraint(f"role IN ({_ROLE_SQL})", name="role_valid"),
        CheckConstraint(
            "(timeline_item_id IS NOT NULL AND initiative_id IS NULL) OR (timeline_item_id IS NULL AND initiative_id IS NOT NULL)",
            name="target_present",
        ),
        Index("ix_timeline_assignments_item", "organization_id", "timeline_item_id", "active"),
        Index("ix_timeline_assignments_initiative", "organization_id", "initiative_id", "active"),
        Index("ix_timeline_assignments_user", "organization_id", "assignee_user_id", "active"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False,
    )
    timeline_item_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    initiative_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    role: Mapped[str] = mapped_column(String(32), nullable=False)
    assignee_user_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="SET NULL"), nullable=True,
    )
    assignee_name: Mapped[str] = mapped_column(String(255), nullable=False)
    team_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    is_external_unverified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    assigned_by_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="SET NULL"), nullable=True,
    )
    assigned_by_name: Mapped[str] = mapped_column(String(255), nullable=False)
    assigned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    change_reason: Mapped[str | None] = mapped_column(Text, nullable=True)


class TimelineDependency(Base):
    """Explicit dependency edge between two timeline items in the same workspace."""

    __tablename__ = "timeline_dependencies"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "source_item_id"],
            ["timeline_items.organization_id", "timeline_items.id"],
            ondelete="CASCADE",
            name="fk_timeline_deps_source",
        ),
        ForeignKeyConstraint(
            ["organization_id", "target_item_id"],
            ["timeline_items.organization_id", "timeline_items.id"],
            ondelete="CASCADE",
            name="fk_timeline_deps_target",
        ),
        CheckConstraint(f"dependency_type IN ({_DEP_SQL})", name="dependency_type_valid"),
        CheckConstraint("source_item_id <> target_item_id", name="distinct_items"),
        UniqueConstraint(
            "organization_id",
            "source_item_id",
            "target_item_id",
            "dependency_type",
            name="uq_timeline_dep_edge",
        ),
        Index("ix_timeline_dependencies_org", "organization_id", "source_item_id", "target_item_id"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False,
    )
    source_item_id: Mapped[str] = mapped_column(String(64), nullable=False)
    target_item_id: Mapped[str] = mapped_column(String(64), nullable=False)
    dependency_type: Mapped[str] = mapped_column(String(24), default="depends_on", nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by_name: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class TimelineHistory(Base):
    """Immutable audit log preserving target dates, ownership changes, statuses, and approvals."""

    __tablename__ = "timeline_history"
    __table_args__ = (
        CheckConstraint("target_kind IN ('initiative', 'timeline_item')", name="target_kind_valid"),
        Index("ix_timeline_history_target", "organization_id", "target_kind", "target_id", "occurred_at"),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(), primary_key=True)
    organization_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False,
    )
    target_kind: Mapped[str] = mapped_column(String(24), nullable=False)
    target_id: Mapped[str] = mapped_column(String(64), nullable=False)
    event_type: Mapped[str] = mapped_column(String(48), nullable=False)
    field_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    previous_value: Mapped[str | None] = mapped_column(Text, nullable=True)
    new_value: Mapped[str | None] = mapped_column(Text, nullable=True)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    actor_user_id: Mapped[str | None] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="SET NULL"), nullable=True,
    )
    actor_name: Mapped[str] = mapped_column(String(255), nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, server_default=text("now()"), nullable=False,
    )
