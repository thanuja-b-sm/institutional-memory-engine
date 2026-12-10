"""Add Organizational Timeline initiatives, items, assignments, dependencies, and history tables."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "e7a2b9d4c105"
down_revision = "d4f1a8c2e9b0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "initiatives",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("organization_id", sa.String(64), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("objectives", sa.Text(), nullable=False),
        sa.Column("priority", sa.String(16), nullable=False),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("review_state", sa.String(24), nullable=False),
        sa.Column("origin", sa.String(16), nullable=False),
        sa.Column("planned_start", sa.DateTime(timezone=True), nullable=True),
        sa.Column("planned_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revised_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("actual_start", sa.DateTime(timezone=True), nullable=True),
        sa.Column("actual_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("date_precision", sa.String(20), nullable=False),
        sa.Column("period_label", sa.String(120), nullable=True),
        sa.Column("delay_reason", sa.Text(), nullable=True),
        sa.Column("expected_outcome", sa.Text(), nullable=False),
        sa.Column("actual_outcome", sa.Text(), nullable=True),
        sa.Column("owner_user_id", sa.String(64), nullable=True),
        sa.Column("owner_name", sa.String(255), nullable=True),
        sa.Column("planned_by_user_id", sa.String(64), nullable=True),
        sa.Column("planned_by_name", sa.String(255), nullable=True),
        sa.Column("approved_by_user_id", sa.String(64), nullable=True),
        sa.Column("approved_by_name", sa.String(255), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("teams", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("related_records", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("evidence_refs", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("priority IN ('low', 'medium', 'high', 'critical')", name=op.f("ck_initiatives_priority_valid")),
        sa.CheckConstraint(
            "status IN ('draft', 'pending_approval', 'approved', 'planned', 'in_progress', 'at_risk', 'blocked', 'on_hold', 'completed', 'cancelled')",
            name=op.f("ck_initiatives_status_valid"),
        ),
        sa.CheckConstraint(
            "review_state IN ('pending_review', 'approved', 'rejected')",
            name=op.f("ck_initiatives_review_state_valid"),
        ),
        sa.CheckConstraint(
            "date_precision IN ('exact', 'month', 'quarter', 'year', 'approximate', 'unknown')",
            name=op.f("ck_initiatives_date_precision_valid"),
        ),
        sa.CheckConstraint("origin IN ('human', 'ai')", name=op.f("ck_initiatives_origin_valid")),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], ondelete="CASCADE", name=op.f("fk_initiatives_organization_id_organizations")),
        sa.ForeignKeyConstraint(["owner_user_id"], ["users.id"], ondelete="SET NULL", name=op.f("fk_initiatives_owner_user_id_users")),
        sa.ForeignKeyConstraint(["planned_by_user_id"], ["users.id"], ondelete="SET NULL", name=op.f("fk_initiatives_planned_by_user_id_users")),
        sa.ForeignKeyConstraint(["approved_by_user_id"], ["users.id"], ondelete="SET NULL", name=op.f("fk_initiatives_approved_by_user_id_users")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_initiatives")),
        sa.UniqueConstraint("organization_id", "id", name="uq_initiatives_org_id"),
    )
    op.create_index("ix_initiatives_org_status", "initiatives", ["organization_id", "status", "planned_end"], unique=False)

    op.create_table(
        "timeline_items",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("organization_id", sa.String(64), nullable=False),
        sa.Column("initiative_id", sa.String(64), nullable=True),
        sa.Column("item_kind", sa.String(24), nullable=False),
        sa.Column("activity_type", sa.String(64), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("priority", sa.String(16), nullable=False),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("review_state", sa.String(24), nullable=False),
        sa.Column("origin", sa.String(16), nullable=False),
        sa.Column("planned_start", sa.DateTime(timezone=True), nullable=True),
        sa.Column("planned_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revised_start", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revised_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revision_reason", sa.Text(), nullable=True),
        sa.Column("actual_start", sa.DateTime(timezone=True), nullable=True),
        sa.Column("actual_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("date_precision", sa.String(20), nullable=False),
        sa.Column("period_label", sa.String(120), nullable=True),
        sa.Column("delay_reason", sa.Text(), nullable=True),
        sa.Column("expected_outcome", sa.Text(), nullable=False),
        sa.Column("success_criteria", sa.Text(), nullable=False),
        sa.Column("actual_outcome", sa.Text(), nullable=True),
        sa.Column("related_incident_id", sa.String(64), nullable=True),
        sa.Column("related_decision_id", sa.String(64), nullable=True),
        sa.Column("related_finding_id", sa.String(64), nullable=True),
        sa.Column("evidence_refs", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("metadata", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "item_kind IN ('activity', 'milestone', 'review', 'outcome', 'deadline', 'event')",
            name=op.f("ck_timeline_items_item_kind_valid"),
        ),
        sa.CheckConstraint("priority IN ('low', 'medium', 'high', 'critical')", name=op.f("ck_timeline_items_priority_valid")),
        sa.CheckConstraint(
            "status IN ('draft', 'pending_approval', 'approved', 'planned', 'in_progress', 'at_risk', 'blocked', 'on_hold', 'completed', 'cancelled')",
            name=op.f("ck_timeline_items_status_valid"),
        ),
        sa.CheckConstraint(
            "review_state IN ('pending_review', 'approved', 'rejected')",
            name=op.f("ck_timeline_items_review_state_valid"),
        ),
        sa.CheckConstraint(
            "date_precision IN ('exact', 'month', 'quarter', 'year', 'approximate', 'unknown')",
            name=op.f("ck_timeline_items_date_precision_valid"),
        ),
        sa.CheckConstraint("origin IN ('human', 'ai')", name=op.f("ck_timeline_items_origin_valid")),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], ondelete="CASCADE", name=op.f("fk_timeline_items_organization_id_organizations")),
        sa.ForeignKeyConstraint(
            ["organization_id", "initiative_id"],
            ["initiatives.organization_id", "initiatives.id"],
            ondelete="SET NULL",
            name="fk_timeline_items_initiative",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_timeline_items")),
        sa.UniqueConstraint("organization_id", "id", name="uq_timeline_items_org_id"),
    )
    op.create_index("ix_timeline_items_org_dates", "timeline_items", ["organization_id", "planned_start", "planned_end"], unique=False)
    op.create_index("ix_timeline_items_org_status", "timeline_items", ["organization_id", "status", "review_state"], unique=False)
    op.create_index("ix_timeline_items_initiative", "timeline_items", ["organization_id", "initiative_id"], unique=False)

    op.create_table(
        "timeline_assignments",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("organization_id", sa.String(64), nullable=False),
        sa.Column("timeline_item_id", sa.String(64), nullable=True),
        sa.Column("initiative_id", sa.String(64), nullable=True),
        sa.Column("role", sa.String(32), nullable=False),
        sa.Column("assignee_user_id", sa.String(64), nullable=True),
        sa.Column("assignee_name", sa.String(255), nullable=False),
        sa.Column("team_name", sa.String(120), nullable=True),
        sa.Column("is_external_unverified", sa.Boolean(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("assigned_by_id", sa.String(64), nullable=True),
        sa.Column("assigned_by_name", sa.String(255), nullable=False),
        sa.Column("assigned_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("change_reason", sa.Text(), nullable=True),
        sa.CheckConstraint(
            "role IN ('planned_by', 'approved_by', 'accountable_owner', 'responsible_person', 'responsible_team', 'execution_lead', 'contributor')",
            name=op.f("ck_timeline_assignments_role_valid"),
        ),
        sa.CheckConstraint(
            "(timeline_item_id IS NOT NULL AND initiative_id IS NULL) OR (timeline_item_id IS NULL AND initiative_id IS NOT NULL)",
            name=op.f("ck_timeline_assignments_target_present"),
        ),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], ondelete="CASCADE", name=op.f("fk_timeline_assignments_organization_id_organizations")),
        sa.ForeignKeyConstraint(["assignee_user_id"], ["users.id"], ondelete="SET NULL", name=op.f("fk_timeline_assignments_assignee_user_id_users")),
        sa.ForeignKeyConstraint(["assigned_by_id"], ["users.id"], ondelete="SET NULL", name=op.f("fk_timeline_assignments_assigned_by_id_users")),
        sa.ForeignKeyConstraint(
            ["organization_id", "timeline_item_id"],
            ["timeline_items.organization_id", "timeline_items.id"],
            ondelete="CASCADE",
            name="fk_timeline_assignments_item",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "initiative_id"],
            ["initiatives.organization_id", "initiatives.id"],
            ondelete="CASCADE",
            name="fk_timeline_assignments_initiative",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_timeline_assignments")),
    )
    op.create_index("ix_timeline_assignments_item", "timeline_assignments", ["organization_id", "timeline_item_id", "active"], unique=False)
    op.create_index("ix_timeline_assignments_initiative", "timeline_assignments", ["organization_id", "initiative_id", "active"], unique=False)
    op.create_index("ix_timeline_assignments_user", "timeline_assignments", ["organization_id", "assignee_user_id", "active"], unique=False)

    op.create_table(
        "timeline_dependencies",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("organization_id", sa.String(64), nullable=False),
        sa.Column("source_item_id", sa.String(64), nullable=False),
        sa.Column("target_item_id", sa.String(64), nullable=False),
        sa.Column("dependency_type", sa.String(24), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("created_by_name", sa.String(255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "dependency_type IN ('depends_on', 'blocks', 'related_to')",
            name=op.f("ck_timeline_dependencies_dependency_type_valid"),
        ),
        sa.CheckConstraint("source_item_id <> target_item_id", name=op.f("ck_timeline_dependencies_distinct_items")),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], ondelete="CASCADE", name=op.f("fk_timeline_dependencies_organization_id_organizations")),
        sa.ForeignKeyConstraint(
            ["organization_id", "source_item_id"],
            ["timeline_items.organization_id", "timeline_items.id"],
            ondelete="CASCADE",
            name="fk_timeline_deps_source",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "target_item_id"],
            ["timeline_items.organization_id", "timeline_items.id"],
            ondelete="CASCADE",
            name="fk_timeline_deps_target",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_timeline_dependencies")),
        sa.UniqueConstraint(
            "organization_id",
            "source_item_id",
            "target_item_id",
            "dependency_type",
            name="uq_timeline_dep_edge",
        ),
    )
    op.create_index("ix_timeline_dependencies_org", "timeline_dependencies", ["organization_id", "source_item_id", "target_item_id"], unique=False)

    op.create_table(
        "timeline_history",
        sa.Column("id", sa.Integer(), sa.Identity(always=False), nullable=False),
        sa.Column("organization_id", sa.String(64), nullable=False),
        sa.Column("target_kind", sa.String(24), nullable=False),
        sa.Column("target_id", sa.String(64), nullable=False),
        sa.Column("event_type", sa.String(48), nullable=False),
        sa.Column("field_name", sa.String(64), nullable=True),
        sa.Column("previous_value", sa.Text(), nullable=True),
        sa.Column("new_value", sa.Text(), nullable=True),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("actor_user_id", sa.String(64), nullable=True),
        sa.Column("actor_name", sa.String(255), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("target_kind IN ('initiative', 'timeline_item')", name=op.f("ck_timeline_history_target_kind_valid")),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], ondelete="CASCADE", name=op.f("fk_timeline_history_organization_id_organizations")),
        sa.ForeignKeyConstraint(["actor_user_id"], ["users.id"], ondelete="SET NULL", name=op.f("fk_timeline_history_actor_user_id_users")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_timeline_history")),
    )
    op.create_index(
        "ix_timeline_history_target",
        "timeline_history",
        ["organization_id", "target_kind", "target_id", "occurred_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_timeline_history_target", table_name="timeline_history")
    op.drop_table("timeline_history")
    op.drop_index("ix_timeline_dependencies_org", table_name="timeline_dependencies")
    op.drop_table("timeline_dependencies")
    op.drop_index("ix_timeline_assignments_user", table_name="timeline_assignments")
    op.drop_index("ix_timeline_assignments_initiative", table_name="timeline_assignments")
    op.drop_index("ix_timeline_assignments_item", table_name="timeline_assignments")
    op.drop_table("timeline_assignments")
    op.drop_index("ix_timeline_items_initiative", table_name="timeline_items")
    op.drop_index("ix_timeline_items_org_status", table_name="timeline_items")
    op.drop_index("ix_timeline_items_org_dates", table_name="timeline_items")
    op.drop_table("timeline_items")
    op.drop_index("ix_initiatives_org_status", table_name="initiatives")
    op.drop_table("initiatives")
