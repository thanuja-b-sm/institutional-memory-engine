"""Add Knowledge Map edges, edge evidence, incident analyses, reassessments, and review audit."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "d4f1a8c2e9b0"
down_revision = "c281d340f9a1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "incident_analyses",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("organization_id", sa.String(64), nullable=False),
        sa.Column("incident_id", sa.String(64), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("provider", sa.String(32), nullable=False),
        sa.Column("model", sa.String(128), nullable=False),
        sa.Column("prompt_version", sa.String(40), nullable=False),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("analysis_data", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("context_digest", sa.String(64), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "status IN ('running', 'completed', 'partial', 'failed')",
            name=op.f("ck_incident_analyses_status_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "incident_id"],
            ["incidents.organization_id", "incidents.id"],
            ondelete="CASCADE",
            name=op.f("fk_incident_analyses_organization_id_incidents"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_incident_analyses")),
    )
    op.create_index(
        "ix_incident_analyses_incident_created",
        "incident_analyses",
        ["organization_id", "incident_id", "created_at"],
        unique=False,
    )

    op.create_table(
        "knowledge_edges",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("organization_id", sa.String(64), nullable=False),
        sa.Column("source_kind", sa.String(32), nullable=False),
        sa.Column("source_id", sa.String(64), nullable=False),
        sa.Column("target_kind", sa.String(32), nullable=False),
        sa.Column("target_id", sa.String(64), nullable=False),
        sa.Column("relationship_type", sa.String(48), nullable=False),
        sa.Column("epistemic_category", sa.String(32), nullable=False),
        sa.Column("review_status", sa.String(24), nullable=False),
        sa.Column("hypothesis_status", sa.String(24), nullable=True),
        sa.Column("confidence", sa.Numeric(4, 3), nullable=True),
        sa.Column("rationale", sa.Text(), nullable=True),
        sa.Column("origin", sa.String(16), nullable=False),
        sa.Column("analysis_id", sa.String(64), nullable=True),
        sa.Column("supersedes_edge_id", sa.String(64), nullable=True),
        sa.Column("reviewed_by_id", sa.String(64), nullable=True),
        sa.Column("reviewed_by_name", sa.String(255), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("review_note", sa.Text(), nullable=True),
        sa.Column("metadata", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "source_kind IN ('incident', 'finding', 'decision', 'cause_hypothesis', 'source', "
            "'passage', 'department', 'responsibility', 'action', 'outcome', 'reassessment')",
            name=op.f("ck_knowledge_edges_source_kind_valid"),
        ),
        sa.CheckConstraint(
            "target_kind IN ('incident', 'finding', 'decision', 'cause_hypothesis', 'source', "
            "'passage', 'department', 'responsibility', 'action', 'outcome', 'reassessment')",
            name=op.f("ck_knowledge_edges_target_kind_valid"),
        ),
        sa.CheckConstraint(
            "relationship_type IN ('INCIDENT_SIMILAR_TO', 'SUPPORTED_BY', 'CONTRADICTED_BY', "
            "'POSSIBLY_CAUSED_BY', 'CAUSED_BY', 'ADDRESSED_BY', 'JUSTIFIED_BY', "
            "'RESPONSIBLE_FOR', 'OWNED_BY', 'RESULTED_IN', 'SUPERSEDES', 'RELATED_TO')",
            name=op.f("ck_knowledge_edges_relationship_type_valid"),
        ),
        sa.CheckConstraint(
            "epistemic_category IN ('observed_fact', 'hypothesis', 'confirmed_explanation')",
            name=op.f("ck_knowledge_edges_epistemic_category_valid"),
        ),
        sa.CheckConstraint(
            "review_status IN ('pending_review', 'approved', 'rejected', 'superseded')",
            name=op.f("ck_knowledge_edges_review_status_valid"),
        ),
        sa.CheckConstraint(
            "hypothesis_status IS NULL OR hypothesis_status IN "
            "('under_investigation', 'supported', 'rejected', 'inconclusive', 'superseded')",
            name=op.f("ck_knowledge_edges_hypothesis_status_valid"),
        ),
        sa.CheckConstraint(
            "confidence IS NULL OR (confidence >= 0 AND confidence <= 1)",
            name=op.f("ck_knowledge_edges_confidence_range"),
        ),
        sa.CheckConstraint(
            "origin IN ('ai', 'human')",
            name=op.f("ck_knowledge_edges_origin_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name=op.f("fk_knowledge_edges_organization_id_organizations"),
        ),
        sa.ForeignKeyConstraint(
            ["analysis_id"],
            ["incident_analyses.id"],
            ondelete="SET NULL",
            name=op.f("fk_knowledge_edges_analysis_id_incident_analyses"),
        ),
        sa.ForeignKeyConstraint(
            ["supersedes_edge_id"],
            ["knowledge_edges.id"],
            ondelete="SET NULL",
            name=op.f("fk_knowledge_edges_supersedes_edge_id_knowledge_edges"),
        ),
        sa.ForeignKeyConstraint(
            ["reviewed_by_id"],
            ["users.id"],
            ondelete="SET NULL",
            name=op.f("fk_knowledge_edges_reviewed_by_id_users"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_knowledge_edges")),
    )
    op.create_index(
        "uq_knowledge_edges_active_link",
        "knowledge_edges",
        ["organization_id", "source_kind", "source_id", "target_kind", "target_id", "relationship_type"],
        unique=True,
        postgresql_where=sa.text("review_status IN ('pending_review', 'approved')"),
    )
    op.create_index(
        "ix_knowledge_edges_org_source",
        "knowledge_edges",
        ["organization_id", "source_kind", "source_id"],
        unique=False,
    )
    op.create_index(
        "ix_knowledge_edges_org_target",
        "knowledge_edges",
        ["organization_id", "target_kind", "target_id"],
        unique=False,
    )
    op.create_index(
        "ix_knowledge_edges_org_status",
        "knowledge_edges",
        ["organization_id", "review_status"],
        unique=False,
    )

    op.create_table(
        "knowledge_edge_evidence",
        sa.Column("id", sa.Integer(), sa.Identity(), nullable=False),
        sa.Column("organization_id", sa.String(64), nullable=False),
        sa.Column("edge_id", sa.String(64), nullable=False),
        sa.Column("evidence_role", sa.String(24), nullable=False),
        sa.Column("source_id", sa.String(64), nullable=True),
        sa.Column("source_chunk_id", sa.Integer(), nullable=True),
        sa.Column("incident_id", sa.String(64), nullable=True),
        sa.Column("decision_version_id", sa.String(64), nullable=True),
        sa.Column("quote", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "evidence_role IN ('supports', 'challenges', 'contextual')",
            name=op.f("ck_knowledge_edge_evidence_evidence_role_valid"),
        ),
        sa.CheckConstraint(
            "source_chunk_id IS NULL OR source_id IS NOT NULL",
            name=op.f("ck_knowledge_edge_evidence_passage_requires_source"),
        ),
        sa.CheckConstraint(
            "num_nonnulls(source_id, incident_id, decision_version_id) >= 1",
            name=op.f("ck_knowledge_edge_evidence_evidence_target_present"),
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name=op.f("fk_knowledge_edge_evidence_organization_id_organizations"),
        ),
        sa.ForeignKeyConstraint(
            ["edge_id"],
            ["knowledge_edges.id"],
            ondelete="CASCADE",
            name=op.f("fk_knowledge_edge_evidence_edge_id_knowledge_edges"),
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "source_id"],
            ["sources.organization_id", "sources.id"],
            ondelete="CASCADE",
            name=op.f("fk_knowledge_edge_evidence_organization_id_sources"),
        ),
        sa.ForeignKeyConstraint(
            ["source_id", "source_chunk_id"],
            ["source_chunks.source_id", "source_chunks.id"],
            ondelete="CASCADE",
            name=op.f("fk_knowledge_edge_evidence_source_id_source_chunks"),
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "incident_id"],
            ["incidents.organization_id", "incidents.id"],
            ondelete="CASCADE",
            name=op.f("fk_knowledge_edge_evidence_organization_id_incidents"),
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "decision_version_id"],
            ["decision_versions.organization_id", "decision_versions.id"],
            ondelete="CASCADE",
            name=op.f("fk_knowledge_edge_evidence_organization_id_decision_versions"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_knowledge_edge_evidence")),
    )
    op.create_index("ix_knowledge_edge_evidence_edge", "knowledge_edge_evidence", ["edge_id"], unique=False)

    op.create_table(
        "incident_reassessments",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("organization_id", sa.String(64), nullable=False),
        sa.Column("incident_id", sa.String(64), nullable=False),
        sa.Column("supersedes_reassessment_id", sa.String(64), nullable=True),
        sa.Column("cause_entity_id", sa.String(64), nullable=True),
        sa.Column("previous_explanation", sa.Text(), nullable=True),
        sa.Column("new_explanation", sa.Text(), nullable=False),
        sa.Column("epistemic_category", sa.String(32), nullable=False),
        sa.Column("assessment_status", sa.String(24), nullable=False),
        sa.Column("rationale", sa.Text(), nullable=False),
        sa.Column("evidence_refs", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("approved_by_id", sa.String(64), nullable=True),
        sa.Column("approved_by_name", sa.String(255), nullable=False),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "epistemic_category IN ('hypothesis', 'confirmed_explanation')",
            name=op.f("ck_incident_reassessments_epistemic_category_valid"),
        ),
        sa.CheckConstraint(
            "assessment_status IN ('under_investigation', 'supported', 'rejected', 'inconclusive', 'superseded')",
            name=op.f("ck_incident_reassessments_assessment_status_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["organization_id", "incident_id"],
            ["incidents.organization_id", "incidents.id"],
            ondelete="CASCADE",
            name=op.f("fk_incident_reassessments_organization_id_incidents"),
        ),
        sa.ForeignKeyConstraint(
            ["supersedes_reassessment_id"],
            ["incident_reassessments.id"],
            ondelete="SET NULL",
            name=op.f("fk_incident_reassessments_supersedes_reassessment_id_incident_reassessments"),
        ),
        sa.ForeignKeyConstraint(
            ["cause_entity_id"],
            ["entities.id"],
            ondelete="SET NULL",
            name=op.f("fk_incident_reassessments_cause_entity_id_entities"),
        ),
        sa.ForeignKeyConstraint(
            ["approved_by_id"],
            ["users.id"],
            ondelete="SET NULL",
            name=op.f("fk_incident_reassessments_approved_by_id_users"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_incident_reassessments")),
    )
    op.create_index(
        "ix_incident_reassessments_incident_approved",
        "incident_reassessments",
        ["organization_id", "incident_id", "approved_at"],
        unique=False,
    )

    op.create_table(
        "knowledge_review_events",
        sa.Column("id", sa.Integer(), sa.Identity(), nullable=False),
        sa.Column("organization_id", sa.String(64), nullable=False),
        sa.Column("target_kind", sa.String(24), nullable=False),
        sa.Column("target_id", sa.String(64), nullable=False),
        sa.Column("action", sa.String(32), nullable=False),
        sa.Column("previous_status", sa.String(24), nullable=True),
        sa.Column("new_status", sa.String(24), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("actor_id", sa.String(64), nullable=True),
        sa.Column("actor_name", sa.String(255), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "target_kind IN ('edge', 'cause_hypothesis')",
            name=op.f("ck_knowledge_review_events_target_kind_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
            name=op.f("fk_knowledge_review_events_organization_id_organizations"),
        ),
        sa.ForeignKeyConstraint(
            ["actor_id"],
            ["users.id"],
            ondelete="SET NULL",
            name=op.f("fk_knowledge_review_events_actor_id_users"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_knowledge_review_events")),
    )
    op.create_index(
        "ix_knowledge_review_events_target",
        "knowledge_review_events",
        ["organization_id", "target_kind", "target_id", "occurred_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_knowledge_review_events_target", table_name="knowledge_review_events")
    op.drop_table("knowledge_review_events")
    op.drop_index("ix_incident_reassessments_incident_approved", table_name="incident_reassessments")
    op.drop_table("incident_reassessments")
    op.drop_index("ix_knowledge_edge_evidence_edge", table_name="knowledge_edge_evidence")
    op.drop_table("knowledge_edge_evidence")
    op.drop_index("ix_knowledge_edges_org_status", table_name="knowledge_edges")
    op.drop_index("ix_knowledge_edges_org_target", table_name="knowledge_edges")
    op.drop_index("ix_knowledge_edges_org_source", table_name="knowledge_edges")
    op.drop_index("uq_knowledge_edges_active_link", table_name="knowledge_edges")
    op.drop_table("knowledge_edges")
    op.drop_index("ix_incident_analyses_incident_created", table_name="incident_analyses")
    op.drop_table("incident_analyses")
