"""Keep finding citations within their workspace and source."""

from alembic import op
import sqlalchemy as sa

revision = "c12a7e29ev02"
down_revision = "e17e0a16ce01"
branch_labels = None
depends_on = None

LINKS = "insight_evidence"
OWNER_KEYS = (
    ("memory_insights", "organization_id", "insight_id", "CASCADE"),
    ("sources", "organization_id", "source_id", "CASCADE"),
    ("source_chunks", "source_id", "source_chunk_id", None),
)
OLD_KEYS = (
    ("memory_insights", "insight_id", "CASCADE"),
    ("sources", "source_id", "CASCADE"),
    ("source_chunks", "source_chunk_id", "SET NULL"),
)


def upgrade() -> None:
    op.add_column(LINKS, sa.Column("organization_id", sa.String(64)))
    op.execute("""
        DO $$
        DECLARE bad_link integer;
        BEGIN
            SELECT e.id INTO bad_link
            FROM insight_evidence e
            JOIN memory_insights i ON i.id = e.insight_id
            JOIN sources s ON s.id = e.source_id
            LEFT JOIN source_chunks c ON c.id = e.source_chunk_id
            WHERE i.organization_id <> s.organization_id
               OR (e.source_chunk_id IS NOT NULL AND c.source_id IS DISTINCT FROM e.source_id)
            ORDER BY e.id LIMIT 1;
            IF FOUND THEN
                RAISE EXCEPTION 'Inconsistent finding citation (insight_evidence.id = %). Review the link before migrating.', bad_link;
            END IF;
        END $$;
    """)
    op.execute("""
        UPDATE insight_evidence e SET organization_id = i.organization_id
        FROM memory_insights i WHERE i.id = e.insight_id
    """)
    op.alter_column(LINKS, "organization_id", existing_type=sa.String(64), nullable=False)
    for table, owner, local, action in OWNER_KEYS:
        if table != "sources":
            op.create_unique_constraint(f"uq_{table}_{owner}", table, [owner, "id"])
        op.create_foreign_key(
            f"fk_{LINKS}_{owner}_{table}", LINKS, table, [owner, local], [owner, "id"], ondelete=action,
        )
    for table, local, _ in OLD_KEYS:
        op.drop_constraint(f"fk_{LINKS}_{local}_{table}", LINKS, type_="foreignkey")
    op.create_index("ix_insight_evidence_organization_id", LINKS, ["organization_id", "source_id"])


def downgrade() -> None:
    op.drop_index("ix_insight_evidence_organization_id", table_name=LINKS)
    for table, local, action in OLD_KEYS:
        op.create_foreign_key(f"fk_{LINKS}_{local}_{table}", LINKS, table, [local], ["id"], ondelete=action)
    for table, owner, _, _ in OWNER_KEYS:
        op.drop_constraint(f"fk_{LINKS}_{owner}_{table}", LINKS, type_="foreignkey")
        if table != "sources":
            op.drop_constraint(f"uq_{table}_{owner}", table, type_="unique")
    op.drop_column(LINKS, "organization_id")
