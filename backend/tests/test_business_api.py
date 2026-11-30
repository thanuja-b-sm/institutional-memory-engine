"""Integration tests for PostgreSQL-backed FastAPI business endpoints."""

from collections.abc import Generator
from urllib.parse import urlparse, urlunparse

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import REPO_ROOT, Settings, get_settings
from app.core.database import get_db
from app.core.security import hash_password
from app.main import create_application
from app.models import (
    Entity,
    Event,
    EventEntity,
    MemoryInsight,
    Organization,
    OrganizationMembership,
    Relationship,
    Source,
    User,
)
from app.models.base import utc_now
from app.seed import seed_nexora

TEST_ORIGIN = "http://127.0.0.1:5173"
TEST_PEPPER = "test-only-login-rate-limit-pepper"


def _resolve_test_db_url() -> str:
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
        pytest.fail("DATABASE_URL or TEST_DATABASE_URL must be configured.")

    final_db = urlparse(url).path.lstrip("/")
    assert final_db.endswith("_test"), f"Refusing to mutate non-test DB '{final_db}'."
    return url


@pytest.fixture(scope="module")
def test_db_url() -> str:
    url = _resolve_test_db_url()
    alembic_cfg = Config(str(REPO_ROOT / "backend" / "alembic.ini"))
    alembic_cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(alembic_cfg, "head")
    return url


@pytest.fixture
def seeded_client(
    test_db_url: str,
) -> Generator[tuple[TestClient, sessionmaker[Session], dict[str, str]], None, None]:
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

    session_factory = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )
    with session_factory() as session:
        with session.begin():
            seed_nexora(session)
            session.add(
                User(
                    id="usr-owner-nexora",
                    email="owner@nexora.local",
                    full_name="Jordan Hayes",
                    password_hash=hash_password("correct-horse-battery-staple"),
                    is_active=True,
                )
            )
            session.flush()
            session.add(
                OrganizationMembership(
                    id="mem-owner-nexora",
                    user_id="usr-owner-nexora",
                    organization_id="org-nexora",
                    role="owner",
                )
            )

    test_settings = Settings(
        _env_file=None,
        database_url=test_db_url,
        login_rate_limit_pepper=TEST_PEPPER,
    )
    app = create_application(test_settings)

    def override_get_db() -> Generator[Session, None, None]:
        with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_settings] = lambda: test_settings

    with TestClient(app) as client:
        login_res = client.post(
            "/api/v1/auth/login",
            json={
                "email": "owner@nexora.local",
                "password": "correct-horse-battery-staple",
            },
            headers={"Origin": TEST_ORIGIN},
        )
        assert login_res.status_code == 200
        csrf_token = login_res.json()["csrfToken"]
        mutation_headers = {
            "Origin": TEST_ORIGIN,
            "X-CSRF-Token": csrf_token,
        }
        yield client, session_factory, mutation_headers

    engine.dispose()


def test_organization_and_overview_endpoints(
    seeded_client: tuple[TestClient, sessionmaker[Session], dict[str, str]],
) -> None:
    client, _, _ = seeded_client

    org_res = client.get("/api/v1/organization")
    assert org_res.status_code == 200
    org = org_res.json()
    assert org["id"] == "org-nexora"
    assert org["name"] == "Nexora Trading & Distribution"
    assert org["isDemo"] is True

    # Unknown or unauthorized org IDs return uniform 403 Forbidden (no existence leak)
    missing_org = client.get("/api/v1/organization?organizationId=org-unknown")
    assert missing_org.status_code == 403

    ov_res = client.get("/api/v1/overview")
    assert ov_res.status_code == 200
    ov = ov_res.json()
    assert ov["organization"]["id"] == "org-nexora"
    assert ov["stats"] == {
        "totalEntities": 31,
        "totalRelationships": 42,
        "evidenceSupportedRelationships": 14,
        "totalSources": 7,
        "totalEvents": 8,
        "openInsights": 2,
    }
    assert len(ov["entities"]) == 31
    assert len(ov["relationships"]) == 42
    assert len(ov["sources"]) == 7
    assert len(ov["events"]) == 8
    assert len(ov["insights"]) == 3
    assert len(ov["recentDecisions"]) == 3
    assert len(ov["recentEvents"]) == 4


def test_graph_entity_detail_neighborhood_and_evidence_serialization(
    seeded_client: tuple[TestClient, sessionmaker[Session], dict[str, str]],
) -> None:
    client, _, _ = seeded_client

    graph_res = client.get("/api/v1/graph")
    assert graph_res.status_code == 200
    graph = graph_res.json()
    assert len(graph["entities"]) == 31
    assert len(graph["relationships"]) == 42

    # Check camelCase & clean metadata extraction on Entity D-014
    d014 = next(e for e in graph["entities"] if e["id"] == "D-014")
    assert "layoutHint" in d014 and d014["layoutHint"] == {"x": 600.0, "y": 390.0}
    assert "evidenceRefs" in d014 and len(d014["evidenceRefs"]) == 1
    assert "evidenceRefs" not in d014["metadata"]
    assert "layout_hint" not in d014

    # Check directional relationships and separated reviewStatus vs evidenceStatus
    rels_by_id = {r["id"]: r for r in graph["relationships"]}
    rel_006 = rels_by_id["REL-006"]
    assert rel_006["sourceId"] == "D-014"
    assert rel_006["targetId"] == "SUP-A"
    assert rel_006["sourceEntityId"] == "D-014"
    assert rel_006["targetEntityId"] == "SUP-A"
    assert rel_006["reviewStatus"] == "verified"
    assert rel_006["evidenceStatus"] == "supported"
    assert rel_006["evidenceRef"] is not None
    assert "review_status" not in rel_006

    rel_002 = rels_by_id["REL-002"]
    assert rel_002["reviewStatus"] == "verified"
    assert rel_002["evidenceStatus"] == "missing"
    assert rel_002["evidenceRef"] is None

    rel_028 = rels_by_id["REL-028"]
    assert rel_028["reviewStatus"] == "verified"
    assert rel_028["evidenceStatus"] == "unavailable"
    assert rel_028["evidenceRef"] is None

    # Entity detail endpoint
    detail_res = client.get("/api/v1/graph/D-014")
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["entity"]["id"] == "D-014"
    assert any(
        c["entity"]["id"] == "SUP-A" and c["direction"] == "outgoing"
        for c in detail["connectedEntities"]
    )
    assert any(d["id"] == "MTG-012" for d in detail["supportingDocuments"])

    # Unknown entity -> 404
    assert client.get("/api/v1/graph/NON-EXISTENT").status_code == 404
    assert client.get("/api/v1/graph/NON-EXISTENT/neighborhood").status_code == 404

    # 1-hop neighborhood preserves focal node, neighbors, and inter-neighbor edges
    nb_res = client.get("/api/v1/graph/D-014/neighborhood")
    assert nb_res.status_code == 200
    nb = nb_res.json()
    nb_ids = {e["id"] for e in nb["entities"]}
    assert {"D-014", "SUP-A", "ASM-004", "MTG-012", "PR-087"}.issubset(nb_ids)
    assert len(nb["entities"]) < 31


def test_sources_listing_and_filters(
    seeded_client: tuple[TestClient, sessionmaker[Session], dict[str, str]],
) -> None:
    client, _, _ = seeded_client

    all_res = client.get("/api/v1/sources")
    assert all_res.status_code == 200
    sources = all_res.json()
    assert len(sources) == 7
    assert all(
        source["uploadedAt"].endswith("Z") and "T" in source["uploadedAt"]
        for source in sources
    )

    failed_res = client.get("/api/v1/sources?status=failed")
    assert failed_res.status_code == 200
    failed = failed_res.json()
    assert len(failed) == 1
    assert failed[0]["id"] == "SRC-007"
    assert failed[0]["rawExcerpt"] == ""
    assert failed[0]["errorMessage"]

    csv_res = client.get("/api/v1/sources?fileType=csv&department=Inventory")
    assert csv_res.status_code == 200
    csv_sources = csv_res.json()
    assert len(csv_sources) == 1
    assert csv_sources[0]["id"] == "SRC-003"
    assert "HV-400" in csv_sources[0]["rawExcerpt"]


def test_timeline_ordering_and_filtering(
    seeded_client: tuple[TestClient, sessionmaker[Session], dict[str, str]],
) -> None:
    client, _, _ = seeded_client

    res = client.get("/api/v1/timeline")
    assert res.status_code == 200
    events = res.json()
    assert len(events) == 8
    assert events[0]["id"] == "TL-007"
    assert events[-1]["id"] == "TL-000"
    timestamps = [e["timestamp"] for e in events]
    assert timestamps == sorted(timestamps, reverse=True)

    # Filter by department, eventType, search, and date range
    filtered = client.get(
        "/api/v1/timeline?department=Procurement&eventType=assumption&search=Supplier%20A"
    )
    assert filtered.status_code == 200
    f_events = filtered.json()
    assert len(f_events) == 1
    assert f_events[0]["id"] == "TL-006"
    assert f_events[0]["primaryEntityId"] == "ASM-004"
    assert "REP-009" in f_events[0]["relatedEntityIds"]

    ranged = client.get(
        "/api/v1/timeline?startDate=2026-11-10T00:00:00Z&endDate=2026-11-13T00:00:00Z"
    )
    assert ranged.status_code == 200
    assert {e["id"] for e in ranged.json()} == {"TL-007", "TL-006", "TL-005"}


def test_insights_listing_and_persistent_status_update(
    seeded_client: tuple[TestClient, sessionmaker[Session], dict[str, str]],
) -> None:
    client, _, mutation_headers = seeded_client

    res = client.get("/api/v1/insights")
    assert res.status_code == 200
    insights = res.json()
    assert len(insights) == 3

    open_res = client.get("/api/v1/insights?status=open")
    assert open_res.status_code == 200
    assert len(open_res.json()) == 2

    # Update INS-001 to reviewed and verify server-attributed reviewedBy persistence
    patch_res = client.patch(
        "/api/v1/insights/INS-001",
        json={"status": "reviewed", "reviewedBy": "Spoofed Name"},
        headers=mutation_headers,
    )
    assert patch_res.status_code == 200
    updated = patch_res.json()
    assert updated["status"] == "reviewed"
    assert updated["reviewedBy"] == "Jordan Hayes"
    assert updated["reviewedAt"] is not None

    # Confirm persisted in PostgreSQL on subsequent GET
    verify_res = client.get("/api/v1/insights?status=reviewed")
    assert verify_res.status_code == 200
    assert [i["id"] for i in verify_res.json()] == ["INS-001"]

    # Invalid status rejected with 422
    bad_res = client.patch(
        "/api/v1/insights/INS-001",
        json={"status": "invalid"},
        headers=mutation_headers,
    )
    assert bad_res.status_code == 422

    # Unknown insight -> 404
    assert (
        client.patch(
            "/api/v1/insights/INS-999",
            json={"status": "reviewed"},
            headers=mutation_headers,
        ).status_code
        == 404
    )


def test_organization_isolation_and_deferred_endpoints(
    seeded_client: tuple[TestClient, sessionmaker[Session], dict[str, str]],
) -> None:
    client, session_factory, mutation_headers = seeded_client

    # Seed a separate organization into the test DB to verify strict isolation
    now = utc_now()
    with session_factory() as session:
        with session.begin():
            session.add(
                Organization(
                    id="org-other",
                    name="Other Org",
                    slug="other-org",
                    description="Isolated tenant",
                    metadata_={"isDemo": False, "region": "Berlin, DE"},
                )
            )
            session.flush()
            session.add(
                Entity(
                    id="OTH-1",
                    organization_id="org-other",
                    type="order",
                    name="Other Order",
                    code="OTH-1",
                    department="Sales",
                    metadata_={},
                )
            )
            session.add(
                Source(
                    id="OTH-SRC-1",
                    organization_id="org-other",
                    name="Other Doc",
                    file_type="TXT",
                    department="Sales",
                    status="completed",
                    metadata_={},
                    uploaded_at=now,
                )
            )
            session.add(
                Event(
                    id="OTH-EVT-1",
                    organization_id="org-other",
                    type="event",
                    title="Other Event",
                    description="Isolated event",
                    occurred_at=now,
                    recorded_at=now,
                    department="Sales",
                    metadata_={},
                )
            )
            session.add(
                MemoryInsight(
                    id="OTH-INS-1",
                    organization_id="org-other",
                    type="Assumption Drift",
                    status="open",
                    severity="low",
                    title="Other Insight",
                    description="Isolated insight",
                    metadata_={},
                )
            )
            session.flush()
            session.add(
                EventEntity(event_id="OTH-EVT-1", entity_id="OTH-1", role="primary")
            )
            session.add(
                Relationship(
                    id="OTH-REL-1",
                    organization_id="org-other",
                    source_entity_id="OTH-1",
                    target_entity_id="OTH-1",
                    type="IMPACTS",
                    review_status="proposed",
                    evidence_status="missing",
                    metadata_={},
                )
            )

    # org-nexora never sees org-other data, and cannot query org-other without membership
    nexora_graph = client.get("/api/v1/graph?organizationId=org-nexora").json()
    assert all(e["id"] != "OTH-1" for e in nexora_graph["entities"])
    assert client.get("/api/v1/graph/OTH-1?organizationId=org-nexora").status_code == 404
    assert (
        client.patch(
            "/api/v1/insights/OTH-INS-1?organizationId=org-nexora",
            json={"status": "reviewed"},
            headers=mutation_headers,
        ).status_code
        == 404
    )
    assert client.get("/api/v1/graph?organizationId=org-other").status_code == 403

    # Grant membership on org-other; now explicit organizationId is required and scoped cleanly
    with session_factory() as session:
        with session.begin():
            session.add(
                OrganizationMembership(
                    id="mem-owner-other",
                    user_id="usr-owner-nexora",
                    organization_id="org-other",
                    role="owner",
                )
            )

    other_graph = client.get("/api/v1/graph?organizationId=org-other").json()
    assert [e["id"] for e in other_graph["entities"]] == ["OTH-1"]

    # Deferred Phase 5 endpoints return explicit 501 Not Implemented once authorized
    ask_res = client.post(
        "/api/v1/memory/ask?organizationId=org-nexora",
        json={"question": "Why is Order #1042 delayed?"},
        headers=mutation_headers,
    )
    assert ask_res.status_code == 501
    upload_res = client.post(
        "/api/v1/sources/upload?organizationId=org-nexora",
        headers=mutation_headers,
    )
    assert upload_res.status_code == 501
