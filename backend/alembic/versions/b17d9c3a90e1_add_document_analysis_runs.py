"""Persist document analysis runs and reviewable AI finding drafts."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "b17d9c3a90e1"
down_revision = "2142ac5db331"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "document_analyses",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("organization_id", sa.String(64), nullable=False),
        sa.Column("source_id", sa.String(64), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("provider", sa.String(32), nullable=False),
        sa.Column("model", sa.String(128), nullable=False),
        sa.Column("prompt_version", sa.String(40), nullable=False),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("findings", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('running', 'completed', 'failed')", name="ck_document_analyses_status_valid"),
        sa.ForeignKeyConstraint(
            ["organization_id", "source_id"], ["sources.organization_id", "sources.id"], ondelete="CASCADE",
            name="fk_document_analyses_organization_id_sources",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_document_analyses"),
    )
    op.create_index(
        "ix_document_analyses_source_created", "document_analyses",
        ["organization_id", "source_id", "created_at"], unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_document_analyses_source_created", table_name="document_analyses")
    op.drop_table("document_analyses")
