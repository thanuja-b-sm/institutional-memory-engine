"""add provenance locators, classifications, and disclaimer

Revision ID: 3a9c4a58b06c
Revises: 40455063ee9b
Create Date: 2026-11-30 19:21:56.704910

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '3a9c4a58b06c'
down_revision: Union[str, Sequence[str], None] = '40455063ee9b'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    classification_check = (
        "evidence_classification IN ('documented_fact', 'investigation_finding', "
        "'formal_recommendation', 'documented_implementation', 'analyst_synthesis', 'unknown')"
    )
    op.add_column(
        'insight_evidence',
        sa.Column(
            'evidence_classification',
            sa.String(length=64),
            nullable=False,
            server_default='unknown',
        ),
    )
    op.create_check_constraint(
        'ck_insight_evidence_insight_evidence_classification_valid',
        'insight_evidence',
        classification_check,
    )
    op.add_column(
        'memory_insights',
        sa.Column(
            'evidence_classification',
            sa.String(length=64),
            nullable=False,
            server_default='analyst_synthesis',
        ),
    )
    op.create_check_constraint(
        'ck_memory_insights_memory_insight_classification_valid',
        'memory_insights',
        classification_check,
    )
    op.add_column('organizations', sa.Column('disclaimer', sa.Text(), nullable=True))
    op.add_column(
        'relationship_evidence',
        sa.Column(
            'evidence_classification',
            sa.String(length=64),
            nullable=False,
            server_default='unknown',
        ),
    )
    op.create_check_constraint(
        'ck_relationship_evidence_rel_evidence_classification_valid',
        'relationship_evidence',
        classification_check,
    )
    op.add_column('source_chunks', sa.Column('chapter_section', sa.String(length=255), nullable=True))
    op.add_column('source_chunks', sa.Column('heading', sa.String(length=255), nullable=True))
    op.add_column('sources', sa.Column('source_url', sa.String(length=1024), nullable=True))
    op.add_column('sources', sa.Column('publisher', sa.String(length=255), nullable=True))
    op.add_column('sources', sa.Column('publication_date', sa.String(length=64), nullable=True))
    op.add_column('sources', sa.Column('citation_text', sa.Text(), nullable=True))
    op.add_column('sources', sa.Column('retrieved_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('sources', 'retrieved_at')
    op.drop_column('sources', 'citation_text')
    op.drop_column('sources', 'publication_date')
    op.drop_column('sources', 'publisher')
    op.drop_column('sources', 'source_url')
    op.drop_column('source_chunks', 'heading')
    op.drop_column('source_chunks', 'chapter_section')
    op.drop_constraint('ck_relationship_evidence_rel_evidence_classification_valid', 'relationship_evidence', type_='check')
    op.drop_column('relationship_evidence', 'evidence_classification')
    op.drop_column('organizations', 'disclaimer')
    op.drop_constraint('ck_memory_insights_memory_insight_classification_valid', 'memory_insights', type_='check')
    op.drop_column('memory_insights', 'evidence_classification')
    op.drop_constraint('ck_insight_evidence_insight_evidence_classification_valid', 'insight_evidence', type_='check')
    op.drop_column('insight_evidence', 'evidence_classification')
