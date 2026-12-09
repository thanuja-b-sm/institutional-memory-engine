"""Allow partially verified document analysis runs."""

from alembic import op

revision = "c281d340f9a1"
down_revision = "b17d9c3a90e1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("ck_document_analyses_status_valid", "document_analyses", type_="check")
    op.create_check_constraint(
        "ck_document_analyses_status_valid", "document_analyses",
        "status IN ('running', 'completed', 'partial', 'failed')",
    )


def downgrade() -> None:
    op.execute("UPDATE document_analyses SET status = 'completed' WHERE status = 'partial'")
    op.drop_constraint("ck_document_analyses_status_valid", "document_analyses", type_="check")
    op.create_check_constraint(
        "ck_document_analyses_status_valid", "document_analyses",
        "status IN ('running', 'completed', 'failed')",
    )
