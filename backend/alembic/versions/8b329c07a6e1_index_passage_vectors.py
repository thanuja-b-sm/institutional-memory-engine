"""Index local retrieval vectors by immutable passage and artifact version."""

from alembic import context, op
from pgvector.sqlalchemy import Vector
import sqlalchemy as sa

revision = "8b329c07a6e1"
down_revision = "36937838b4ec"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode() and not op.get_bind().scalar(
        sa.text("SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector')")
    ):
        raise RuntimeError("Install pgvector and run CREATE EXTENSION vector in this database as an administrator.")
    op.create_table(
        "passage_embeddings",
        sa.Column("passage_id", sa.Integer(), nullable=False),
        sa.Column("profile", sa.String(96), nullable=False),
        sa.Column("window_index", sa.Integer(), nullable=False),
        sa.Column("start_offset", sa.Integer(), nullable=False),
        sa.Column("end_offset", sa.Integer(), nullable=False),
        sa.Column("embedding", Vector(384), nullable=False),
        sa.CheckConstraint(
            "window_index >= 0 AND start_offset >= 0 AND end_offset > start_offset",
            name=op.f("ck_passage_embeddings_valid_window"),
        ),
        sa.ForeignKeyConstraint(
            ["passage_id"], ["source_chunks.id"], name=op.f("fk_passage_embeddings_passage_id_source_chunks"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("passage_id", "profile", "window_index", name=op.f("pk_passage_embeddings")),
    )


def downgrade() -> None:
    op.drop_table("passage_embeddings")
