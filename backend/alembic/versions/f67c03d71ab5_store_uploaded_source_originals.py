"""Store original source uploads alongside their indexed passages."""

from alembic import op
import sqlalchemy as sa


revision = "f67c03d71ab5"
down_revision = "3a9c4a58b06c"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "source_originals",
        sa.Column("source_id", sa.String(64), primary_key=True),
        sa.Column("content", sa.LargeBinary(), nullable=False),
        sa.ForeignKeyConstraint(["source_id"], ["sources.id"], ondelete="CASCADE"),
    )


def downgrade() -> None:
    op.drop_table("source_originals")
