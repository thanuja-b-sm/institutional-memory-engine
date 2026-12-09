"""Add evidence artifacts, extraction revisions, and searchable passage locators."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import TSVECTOR

revision = "e17e0a16ce01"
down_revision = "b8533aa2fd19"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_unique_constraint("uq_sources_organization_id", "sources", ["organization_id", "id"])
    op.create_index("ix_sources_library", "sources", ["organization_id", "uploaded_at", "id"])
    op.create_table(
        "evidence_artifacts",
        sa.Column("source_id", sa.String(64), primary_key=True),
        sa.Column("organization_id", sa.String(64), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("storage_key", sa.String(160), unique=True, nullable=False),
        sa.Column("byte_count", sa.Integer, nullable=False),
        sa.Column("filename", sa.String(255), nullable=False),
        sa.Column("media_type", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(
            ["organization_id", "source_id"], ["sources.organization_id", "sources.id"], ondelete="CASCADE"
        ),
        sa.UniqueConstraint("organization_id", "sha256"),
        sa.CheckConstraint("byte_count > 0", name="positive_bytes"),
    )
    op.create_table(
        "extraction_revisions",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("source_id", sa.String(64), sa.ForeignKey("sources.id", ondelete="CASCADE"), nullable=False),
        sa.Column("pipeline_version", sa.String(40), nullable=False),
        sa.Column("delimiter", sa.String(1)),
        sa.Column("superseded_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("source_id", "id"),
    )
    op.create_index(
        "ix_extraction_revisions_active", "extraction_revisions", ["source_id"],
        unique=True, postgresql_where=sa.text("superseded_at IS NULL"),
    )
    op.add_column("source_chunks", sa.Column("revision_id", sa.Integer))
    op.add_column("source_chunks", sa.Column("locator_kind", sa.String(10)))
    op.add_column("source_chunks", sa.Column("locator_start", sa.Integer))
    op.add_column("source_chunks", sa.Column("locator_end", sa.Integer))
    op.add_column(
        "source_chunks",
        sa.Column(
            "search_vector", TSVECTOR(),
            sa.Computed("to_tsvector('simple'::regconfig, content)", persisted=True), nullable=False,
        ),
    )
    op.execute("""
        INSERT INTO extraction_revisions (source_id, pipeline_version, created_at)
        SELECT s.id, 'legacy', coalesce(s.processed_at, s.uploaded_at)
        FROM sources s WHERE EXISTS (SELECT 1 FROM source_chunks c WHERE c.source_id = s.id)
    """)
    op.execute("""
        UPDATE source_chunks c SET revision_id = r.id
        FROM extraction_revisions r WHERE r.source_id = c.source_id
    """)
    op.execute("""
        UPDATE source_chunks c
        SET locator_kind = 'page', locator_start = c.page_number, locator_end = c.page_number
        FROM source_originals o
        WHERE o.source_id = c.source_id AND c.page_number > 0
    """)
    op.alter_column("source_chunks", "revision_id", existing_type=sa.Integer(), nullable=False)
    op.drop_constraint("uq_source_chunks_source_idx", "source_chunks", type_="unique")
    op.create_unique_constraint(
        "uq_source_chunks_revision_id", "source_chunks", ["revision_id", "chunk_index"],
    )
    op.create_foreign_key(
        "fk_source_chunks_source_id_extraction_revisions", "source_chunks", "extraction_revisions",
        ["source_id", "revision_id"], ["source_id", "id"], ondelete="CASCADE",
    )
    op.create_check_constraint(
        "valid_locator", "source_chunks",
        "(locator_kind IS NULL AND locator_start IS NULL AND locator_end IS NULL) OR "
        "(locator_kind IS NOT NULL AND locator_kind IN ('page', 'line', 'record') AND "
        "locator_start IS NOT NULL AND locator_end IS NOT NULL AND "
        "locator_start > 0 AND locator_end >= locator_start AND "
        "(locator_kind <> 'page' OR locator_start = locator_end))",
    )
    op.create_index("ix_source_chunks_search", "source_chunks", ["search_vector"], postgresql_using="gin")


def downgrade() -> None:
    if op.get_bind().scalar(sa.text("SELECT EXISTS (SELECT 1 FROM evidence_artifacts)")):
        raise RuntimeError("Restore a pre-EV-01 database and original-storage backup to roll back.")
    op.drop_index("ix_source_chunks_search", table_name="source_chunks")
    op.drop_constraint("ck_source_chunks_valid_locator", "source_chunks", type_="check")
    op.drop_constraint("fk_source_chunks_source_id_extraction_revisions", "source_chunks", type_="foreignkey")
    op.drop_constraint("uq_source_chunks_revision_id", "source_chunks", type_="unique")
    op.create_unique_constraint("uq_source_chunks_source_idx", "source_chunks", ["source_id", "chunk_index"])
    for column in ("search_vector", "locator_end", "locator_start", "locator_kind", "revision_id"):
        op.drop_column("source_chunks", column)
    op.drop_table("extraction_revisions")
    op.drop_table("evidence_artifacts")
    op.drop_index("ix_sources_library", table_name="sources")
    op.drop_constraint("uq_sources_organization_id", "sources", type_="unique")
