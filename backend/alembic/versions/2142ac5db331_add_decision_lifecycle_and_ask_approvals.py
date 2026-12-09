"""add decision lifecycle and ask approvals

Revision ID: 2142ac5db331
Revises: 1d6c3537d968
Create Date: 2026-12-09 12:18:46.066269

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = '2142ac5db331'
down_revision: Union[str, Sequence[str], None] = '1d6c3537d968'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


REVIEW_CHECK = "ck_decision_reviews_outcome_consistent"


def replace_review_check(outcomes: str) -> None:
    op.drop_constraint(op.f(REVIEW_CHECK), "decision_reviews", type_="check")
    op.create_check_constraint(
        op.f(REVIEW_CHECK), "decision_reviews",
        "(outcome IS NULL AND closed_at IS NULL AND reason IS NULL AND reviewer_name IS NULL "
        "AND approved_version_id IS NULL) OR (closed_at IS NOT NULL AND reason IS NOT NULL "
        "AND reviewer_name IS NOT NULL AND ((outcome IN ('approve', 'revise') "
        f"AND approved_version_id IS NOT NULL) OR (outcome IN ({outcomes}) "
        "AND approved_version_id IS NULL)) AND outcome IS NOT NULL)",
    )


def rebuild_version_search(*, expanded: bool) -> None:
    fields = ("title", "rationale", "scope", "assumptions", "authority", "review_condition")
    if expanded:
        fields += ("alternatives", "owner", "department", "contributors", "exclusions",
                   "expected_outcome", "observed_outcome")
    document = " || ' ' || ".join(f"coalesce(fields->>'{field}', '')" for field in fields)
    op.drop_index("ix_decision_versions_search", table_name="decision_versions")
    op.drop_column("decision_versions", "search_vector")
    op.add_column("decision_versions", sa.Column(
        "search_vector", postgresql.TSVECTOR(),
        sa.Computed(f"to_tsvector('simple'::regconfig, {document})", persisted=True), nullable=False,
    ))
    op.create_index("ix_decision_versions_search", "decision_versions", ["search_vector"], postgresql_using="gin")


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('ask_approvals',
        sa.Column('id', sa.String(length=64), nullable=False),
        sa.Column('organization_id', sa.String(length=64), nullable=False),
        sa.Column('actor_id', sa.String(length=64), nullable=False),
        sa.Column('references', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column('payload_digest', sa.String(length=64), nullable=False),
        sa.Column('model', sa.String(length=128), nullable=False),
        sa.Column('consent_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('used_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['actor_id'], ['users.id'], name=op.f('fk_ask_approvals_actor_id_users'), ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['organization_id'], ['organizations.id'], name=op.f('fk_ask_approvals_organization_id_organizations'), ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_ask_approvals'))
    )
    op.create_index('ix_ask_approvals_expiry', 'ask_approvals', ['organization_id', 'expires_at'], unique=False)
    op.create_index('ix_ask_approvals_usage', 'ask_approvals', ['organization_id', 'used_at'], unique=False)
    op.create_table('decision_archive_events',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('organization_id', sa.String(length=64), nullable=False),
        sa.Column('decision_id', sa.String(length=64), nullable=False),
        sa.Column('actor_id', sa.String(length=64), nullable=True),
        sa.Column('actor_name', sa.String(length=255), nullable=False),
        sa.Column('occurred_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('archived', sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(['actor_id'], ['users.id'], name=op.f('fk_decision_archive_events_actor_id_users'), ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['organization_id', 'decision_id'], ['decisions.organization_id', 'decisions.id'], name=op.f('fk_decision_archive_events_organization_id_decisions'), ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_decision_archive_events'))
    )
    op.create_index('ix_decision_archive_events_history', 'decision_archive_events', ['organization_id', 'decision_id', 'occurred_at'], unique=False)
    op.add_column('decisions', sa.Column('terminal_status', sa.String(length=12), nullable=True))
    op.add_column('decisions', sa.Column('archived_at', sa.DateTime(timezone=True), nullable=True))
    op.create_check_constraint(
        "terminal_status_consistent", "decisions",
        "terminal_status IS NULL OR (terminal_status IN ('expired', 'revoked') AND active_version_id IS NOT NULL)",
    )
    replace_review_check("'reaffirm', 'defer', 'expire', 'revoke'")
    rebuild_version_search(expanded=True)
    op.add_column('organizations', sa.Column('ask_approved_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('organizations', sa.Column('ask_approved_by', sa.String(length=64), nullable=True))
    op.create_foreign_key(op.f('fk_organizations_ask_approved_by_users'), 'organizations', 'users', ['ask_approved_by'], ['id'], ondelete='SET NULL')


def downgrade() -> None:
    """Restore the baseline schema when no new lifecycle history needs preserving."""
    if op.get_bind().scalar(sa.text(
        "SELECT EXISTS (SELECT 1 FROM decision_archive_events) OR "
        "EXISTS (SELECT 1 FROM decision_reviews WHERE outcome IN ('expire', 'revoke'))"
    )):
        raise RuntimeError("Restore the pre-upgrade backup to retain lifecycle history when rolling back.")
    replace_review_check("'reaffirm', 'defer'")
    rebuild_version_search(expanded=False)
    op.drop_constraint(op.f("ck_decisions_terminal_status_consistent"), "decisions", type_="check")
    op.drop_constraint(op.f('fk_organizations_ask_approved_by_users'), 'organizations', type_='foreignkey')
    op.drop_column('organizations', 'ask_approved_by')
    op.drop_column('organizations', 'ask_approved_at')
    op.drop_column('decisions', 'archived_at')
    op.drop_column('decisions', 'terminal_status')
    op.drop_index('ix_decision_archive_events_history', table_name='decision_archive_events')
    op.drop_table('decision_archive_events')
    op.drop_index('ix_ask_approvals_usage', table_name='ask_approvals')
    op.drop_index('ix_ask_approvals_expiry', table_name='ask_approvals')
    op.drop_table('ask_approvals')
