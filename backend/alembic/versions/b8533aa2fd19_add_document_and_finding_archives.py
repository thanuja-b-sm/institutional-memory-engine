"""Add reversible archives for documents and findings."""

from alembic import op
import sqlalchemy as sa

revision = "b8533aa2fd19"
down_revision = "f67c03d71ab5"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table in ("sources", "memory_insights"):
        op.add_column(table, sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("insight_evidence", sa.Column("id", sa.Integer(), sa.Identity(), nullable=False))
    op.drop_constraint("pk_insight_evidence", "insight_evidence", type_="primary")
    op.create_primary_key("pk_insight_evidence", "insight_evidence", ["id"])
    op.create_unique_constraint(
        "uq_insight_evidence_passage_role",
        "insight_evidence",
        ["insight_id", "source_id", "source_chunk_id", "evidence_role"],
        postgresql_nulls_not_distinct=True,
    )


def downgrade() -> None:
    if op.get_bind().execute(sa.text(
        "SELECT 1 FROM insight_evidence GROUP BY insight_id, source_id, evidence_role HAVING count(*) > 1 LIMIT 1"
    )).first():
        raise RuntimeError("The previous schema cannot store multiple passages per document and evidence role.")
    op.drop_constraint("uq_insight_evidence_passage_role", "insight_evidence", type_="unique")
    op.drop_constraint("pk_insight_evidence", "insight_evidence", type_="primary")
    op.create_primary_key("pk_insight_evidence", "insight_evidence", ["insight_id", "source_id", "evidence_role"])
    op.drop_column("insight_evidence", "id")
    for table in ("memory_insights", "sources"):
        op.drop_column(table, "archived_at")
