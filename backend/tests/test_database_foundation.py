"""PostgreSQL schema, constraints, Alembic, seeding, and readiness tests."""

from collections.abc import Generator
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse, urlunparse

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, inspect, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import REPO_ROOT, Settings, get_settings
from app.core.database import check_database_connection
from app.main import create_application
from app.models import (
    Entity,
    Event,
    EventEntity,
    InsightEvidence,
    MemoryInsight,
    Organization,
    Relationship,
    RelationshipEvidence,
    Source,
    SourceChunk,
)
from app.seed import seed_nexora


def _resolve_test_database_url() -> str:
    """Resolve dedicated *_test PostgreSQL URL without ever targeting dev DB."""
    settings = Settings()
    if settings.test_database_url is not None:
        url = settings.test_database_url.get_secret_value()
    elif settings.database_url is not None:
        raw = settings.database_url.get_secret_value()
        parsed = urlparse(raw)
        db_name = parsed.path.lstrip("/")
        if not db_name.endswith("_test"):
            db_name = f"{db_name}_test"
        url = urlunparse(parsed._replace(path=f"/{db_name}"))
    else:
        pytest.fail(
            "DATABASE_URL or TEST_DATABASE_URL must be configured to run PostgreSQL tests."
        )

    parsed_final = urlparse(url)
    final_db = parsed_final.path.lstrip("/")
    assert final_db.endswith("_test"), (
        f"Refusing to run destructive test cleanup against non-test DB '{final_db}'."
    )
    return url


@pytest.fixture(scope="module")
def test_db_url() -> str:
    """Ensure Alembic migrations are applied to the dedicated *_test database."""
    url = _resolve_test_database_url()
    alembic_cfg = Config(str(REPO_ROOT / "backend" / "alembic.ini"))
    alembic_cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(alembic_cfg, "head")
    return url


@pytest.fixture
def db_session(test_db_url: str) -> Generator[Session, None, None]:
    """Provide a clean test database session truncated before each test."""
    engine = create_engine(test_db_url, pool_pre_ping=True, future=True)
    with engine.begin() as conn:
        conn.execute(
            text(
                "TRUNCATE TABLE login_rate_limits, user_sessions, organization_memberships, "
                "users, insight_evidence, event_entities, relationship_evidence, "
                "source_chunks, memory_insights, events, relationships, sources, "
                "entities, organizations RESTART IDENTITY CASCADE"
            )
        )
    factory = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )
    with factory() as session:
        yield session
    engine.dispose()


def test_alembic_creates_all_expected_tables(test_db_url: str) -> None:
    """Verify all 10 required domain tables exist in PostgreSQL after migration."""
    engine = create_engine(test_db_url, future=True)
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    engine.dispose()

    expected = {
        "organizations",
        "entities",
        "relationships",
        "sources",
        "source_chunks",
        "relationship_evidence",
        "events",
        "event_entities",
        "memory_insights",
        "insight_evidence",
        "users",
        "organization_memberships",
        "user_sessions",
        "login_rate_limits",
    }
    assert expected.issubset(tables)


def test_sqlalchemy_model_creation_and_fk_integrity(db_session: Session) -> None:
    """Verify valid model persistence and foreign-key rejection for orphan entities."""
    org = Organization(
        id="org-test",
        name="Test Org",
        slug="test-org",
        description="Test description",
        metadata_={"region": "Test"},
    )
    db_session.add(org)
    db_session.flush()

    e1 = Entity(
        id="E-1",
        organization_id="org-test",
        type="order",
        name="Order 1",
        code="E-1",
        metadata_={},
    )
    db_session.add(e1)
    db_session.commit()

    assert db_session.get(Entity, "E-1") is not None

    orphan = Entity(
        id="E-ORPHAN",
        organization_id="org-missing",
        type="order",
        name="Orphan",
        metadata_={},
    )
    db_session.add(orphan)
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()


def test_relationship_uniqueness_and_evidence_status_validation(db_session: Session) -> None:
    """Verify duplicate directional relationships and invalid statuses are rejected."""
    db_session.add(
        Organization(id="org-test", name="Test Org", slug="test-org", metadata_={})
    )
    db_session.flush()
    db_session.add_all(
        [
            Entity(
                id="E-SRC",
                organization_id="org-test",
                type="decision",
                name="Decision",
                metadata_={},
            ),
            Entity(
                id="E-TGT",
                organization_id="org-test",
                type="supplier",
                name="Supplier",
                metadata_={},
            ),
        ]
    )
    db_session.flush()

    # Verified relationship can independently have missing evidence_status
    rel = Relationship(
        id="REL-1",
        organization_id="org-test",
        source_entity_id="E-SRC",
        target_entity_id="E-TGT",
        type="SELECTED",
        review_status="verified",
        evidence_status="missing",
        metadata_={},
    )
    db_session.add(rel)
    db_session.flush()

    # Duplicate directional relationship (same org, source, target, type) rejected
    dup = Relationship(
        id="REL-2",
        organization_id="org-test",
        source_entity_id="E-SRC",
        target_entity_id="E-TGT",
        type="SELECTED",
        review_status="proposed",
        evidence_status="missing",
        metadata_={},
    )
    db_session.add(dup)
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()

    # Invalid evidence_status rejected by check constraint
    invalid_status = Relationship(
        id="REL-BAD",
        organization_id="org-test",
        source_entity_id="E-SRC",
        target_entity_id="E-TGT",
        type="IMPACTS",
        review_status="verified",
        evidence_status="fabricated",
        metadata_={},
    )
    db_session.add(invalid_status)
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()


def test_seed_nexora_counts_idempotency_and_provenance(db_session: Session) -> None:
    """Verify Nexora seed counts, repeated run idempotency, and provenance integrity."""
    summary_first = seed_nexora(db_session)
    db_session.commit()

    assert summary_first.organizations == 1
    assert summary_first.entities == 31
    assert summary_first.sources == 7
    assert summary_first.source_chunks == 6
    assert summary_first.relationships == 42
    assert summary_first.relationship_evidence == 15
    assert summary_first.events == 8
    assert summary_first.event_entities == 32
    assert summary_first.memory_insights == 3
    assert summary_first.insight_evidence == 6

    # Second run must remain idempotent with zero duplicate records
    seed_nexora(db_session)
    db_session.commit()

    assert len(db_session.scalars(select(Organization)).all()) == 1
    assert len(db_session.scalars(select(Entity)).all()) == 31
    assert len(db_session.scalars(select(Source)).all()) == 7
    assert len(db_session.scalars(select(SourceChunk)).all()) == 6
    assert len(db_session.scalars(select(Relationship)).all()) == 42
    assert len(db_session.scalars(select(RelationshipEvidence)).all()) == 15
    assert len(db_session.scalars(select(Event)).all()) == 8
    assert len(db_session.scalars(select(EventEntity)).all()) == 32
    assert len(db_session.scalars(select(MemoryInsight)).all()) == 3
    assert len(db_session.scalars(select(InsightEvidence)).all()) == 6

    # Separate verification vs evidence availability check
    rels = db_session.scalars(select(Relationship)).all()
    assert all(r.review_status == "verified" for r in rels)
    supported = [r for r in rels if r.evidence_status == "supported"]
    missing = [r for r in rels if r.evidence_status == "missing"]
    unavailable = [r for r in rels if r.evidence_status == "unavailable"]
    assert len(supported) == 14
    assert len(missing) == 27
    assert len(unavailable) == 1
    assert unavailable[0].id == "REL-028"

    # Known data quality checks: SRC-007 is failed with 0 chunks and unavailable citation
    src_007 = db_session.get(Source, "SRC-007")
    assert src_007 is not None
    assert src_007.status == "failed"
    src_007_chunks = db_session.scalars(
        select(SourceChunk).where(SourceChunk.source_id == "SRC-007")
    ).all()
    assert src_007_chunks == []

    rel_028_ev = db_session.scalar(
        select(RelationshipEvidence).where(
            RelationshipEvidence.relationship_id == "REL-028"
        )
    )
    assert rel_028_ev is not None
    assert rel_028_ev.source_id == "SRC-007"
    assert rel_028_ev.availability_status == "unavailable"

    # DOC-POL-04 has no fabricated evidenceRefs
    doc_pol_04 = db_session.get(Entity, "DOC-POL-04")
    assert doc_pol_04 is not None
    assert "evidenceRefs" not in doc_pol_04.metadata_

    # Event-entity and Insight-evidence associations
    tl_006_links = db_session.scalars(
        select(EventEntity).where(EventEntity.event_id == "TL-006")
    ).all()
    assert any(link.entity_id == "ASM-004" and link.role == "primary" for link in tl_006_links)
    assert any(link.entity_id == "REP-009" and link.role == "related" for link in tl_006_links)

    ins_001_ev = db_session.scalars(
        select(InsightEvidence).where(InsightEvidence.insight_id == "INS-001")
    ).all()
    assert len(ins_001_ev) == 2
    assert any(
        ev.source_id == "SRC-002" and ev.evidence_role == "challenges"
        for ev in ins_001_ev
    )


def test_readiness_endpoint_live_and_unconfigured(
    monkeypatch: pytest.MonkeyPatch,
    test_db_url: str,
) -> None:
    """Readiness endpoint returns 200 when connected and 503 when DB is unavailable."""
    # Connected check using dedicated test DB
    connected, err = check_database_connection(test_db_url)
    assert connected is True
    assert err is None

    app = create_application(Settings(_env_file=None))
    app.dependency_overrides[get_settings] = lambda: Settings(
        _env_file=None,
        database_url=test_db_url,
    )
    client = TestClient(app)

    ready_res = client.get("/api/v1/health/ready")
    assert ready_res.status_code == 200
    assert ready_res.json() == {
        "status": "ready",
        "database": "connected",
        "detail": None,
    }

    # Liveness continues working without DB
    live_res = client.get("/api/v1/health")
    assert live_res.status_code == 200

    # Missing DATABASE_URL returns 503 without leaking credentials
    monkeypatch.delenv("DATABASE_URL", raising=False)
    unconfigured_app = create_application(Settings(_env_file=None))
    unconfigured_app.dependency_overrides[get_settings] = lambda: Settings(
        _env_file=None,
        database_url=None,
    )
    unconfigured_client = TestClient(unconfigured_app)
    not_ready_res = unconfigured_client.get("/api/v1/health/ready")
    assert not_ready_res.status_code == 503
    body = not_ready_res.json()
    assert body["status"] == "not_ready"
    assert body["database"] == "unavailable"
    assert body["detail"] == "DATABASE_URL is not configured."
