"""Verification suite for the Space Shuttle Safety Case Study real dataset & API endpoints."""

from collections.abc import Generator
import json
from urllib.parse import urlparse, urlunparse

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import REPO_ROOT, Settings, get_settings
from app.core.database import get_db
from app.core.security import hash_password
from app.main import create_application
from app.models import (
    Entity,
    Event,
    EventEntity,
    InsightEvidence,
    MemoryInsight,
    Organization,
    OrganizationMembership,
    Relationship,
    RelationshipEvidence,
    Source,
    SourceChunk,
    User,
)
from scripts.import_case_study import CASE_STUDY_PATH, import_case_study

TRUSTED_ORIGIN = "http://127.0.0.1:5173"
TEST_PEPPER = "real-dataset-test-pepper-do-not-use-in-prod"
STRONG_PASSWORD = "shuttle-safety-case-study-99"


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
    assert final_db.endswith("_test"), f"Refusing test run against non-test DB '{final_db}'."
    return url


@pytest.fixture(scope="module")
def real_dataset_test_db_url() -> str:
    url = _resolve_test_db_url()
    alembic_cfg = Config(str(REPO_ROOT / "backend" / "alembic.ini"))
    alembic_cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(alembic_cfg, "head")
    return url


@pytest.fixture
def case_study_client(
    real_dataset_test_db_url: str,
) -> Generator[tuple[TestClient, sessionmaker[Session], dict[str, str]], None, None]:
    engine = create_engine(real_dataset_test_db_url, pool_pre_ping=True, future=True)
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
        import_case_study(session, verify_raw=False)
        with session.begin():
            session.add(
                Organization(
                    id="org-isolated-secondary",
                    name="Secondary Audit Workspace",
                    slug="secondary-audit",
                    description="Isolated empty organization",
                    metadata_={"isEmpty": True, "region": "Global"},
                )
            )
            session.add_all(
                [
                    User(
                        id="usr-case-owner",
                        email="analyst@case.test",
                        full_name="Case Researcher",
                        password_hash=hash_password(STRONG_PASSWORD),
                        is_active=True,
                    ),
                    User(
                        id="usr-case-viewer",
                        email="viewer@case.test",
                        full_name="Read Only Reviewer",
                        password_hash=hash_password(STRONG_PASSWORD),
                        is_active=True,
                    ),
                ]
            )
            session.flush()
            session.add_all(
                [
                    OrganizationMembership(
                        id="mem-case-owner",
                        user_id="usr-case-owner",
                        organization_id="org-space-shuttle-case-study",
                        role="owner",
                    ),
                    OrganizationMembership(
                        id="mem-case-viewer",
                        user_id="usr-case-viewer",
                        organization_id="org-space-shuttle-case-study",
                        role="viewer",
                    ),
                ]
            )

    test_settings = Settings(
        _env_file=None,
        database_url=real_dataset_test_db_url,
        login_rate_limit_pepper=TEST_PEPPER,
        app_env="development",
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
            json={"email": "analyst@case.test", "password": STRONG_PASSWORD},
            headers={"Origin": TRUSTED_ORIGIN},
        )
        assert login_res.status_code == 200
        headers = {
            "Origin": TRUSTED_ORIGIN,
            "X-CSRF-Token": login_res.json()["csrfToken"],
        }
        yield client, session_factory, headers

    engine.dispose()


def test_real_dataset_import_idempotency_provenance_and_classifications(
    case_study_client: tuple[TestClient, sessionmaker[Session], dict[str, str]],
) -> None:
    """Verify idempotent import, valid FKs, zero unsupported claims, and provenance."""
    _, session_factory, _ = case_study_client
    expected = json.loads(CASE_STUDY_PATH.read_text(encoding="utf-8"))

    # Re-running importer against populated DB must remain idempotent
    with session_factory() as session:
        second_summary = import_case_study(session, verify_raw=True)
        assert second_summary.organization_id == "org-space-shuttle-case-study"
        assert second_summary.sources == 5
        assert second_summary.source_chunks == 14
        assert second_summary.entities == len(expected["entities"])
        assert second_summary.relationships == len(expected["relationships"])
        assert second_summary.events == len(expected["events"])
        assert second_summary.insights == len(expected["insights"])

        org = session.get(Organization, "org-space-shuttle-case-study")
        assert org is not None
        assert org.disclaimer
        assert "fictional" not in org.name.lower()

        # Every source has provenance URL + SHA-256 checksum
        sources = session.scalars(select(Source)).all()
        assert len(sources) == 5
        for src in sources:
            assert src.source_url and src.source_url.startswith("https://")
            assert src.checksum_sha256 and len(src.checksum_sha256) == 64

        # Every supported relationship has >=1 valid RelationshipEvidence referencing source + chunk
        rels = session.scalars(select(Relationship)).all()
        supported_rels = [r for r in rels if r.evidence_status == "supported"]
        assert len(supported_rels) == len(rels)
        for rel in supported_rels:
            assert rel.confidence is None  # not fabricated when unestablished
            ev_rows = session.scalars(
                select(RelationshipEvidence).where(
                    RelationshipEvidence.relationship_id == rel.id
                )
            ).all()
            assert len(ev_rows) >= 1
            for ev in ev_rows:
                assert session.get(Source, ev.source_id) is not None
                assert ev.source_chunk_id is not None
                chunk = session.get(SourceChunk, ev.source_chunk_id)
                assert chunk is not None and chunk.source_id == ev.source_id
                assert ev.evidence_classification in {
                    "documented_fact",
                    "investigation_finding",
                    "formal_recommendation",
                    "documented_implementation",
                }

        # Every application-created insight uses analyst_synthesis and valid InsightEvidence links
        insights = session.scalars(select(MemoryInsight)).all()
        assert len(insights) == 4
        for ins in insights:
            assert ins.evidence_classification == "analyst_synthesis"
            assert ins.confidence is None
            iev_rows = session.scalars(
                select(InsightEvidence).where(InsightEvidence.insight_id == ins.id)
            ).all()
            assert len(iev_rows) >= 2
            for iev in iev_rows:
                assert session.get(Source, iev.source_id) is not None
                assert iev.source_chunk_id is not None
                assert session.get(SourceChunk, iev.source_chunk_id) is not None


def test_real_dataset_api_endpoints_authority_chain_and_rbac(
    case_study_client: tuple[TestClient, sessionmaker[Session], dict[str, str]],
) -> None:
    """Verify real case study API serialization, CAIB p. 100 authority chain, isolation, and RBAC."""
    client, _, headers = case_study_client

    # Health endpoints remain public
    assert client.get("/api/v1/health").status_code == 200
    assert client.get("/api/v1/health/ready").status_code == 200

    # Organization & Overview return real case study metadata + disclaimer
    org = client.get("/api/v1/organization").json()
    assert org["id"] == "org-space-shuttle-case-study"
    assert org["name"] == "Space Shuttle Safety Case Study"
    assert org["disclaimer"]
    assert "isDemo" not in org

    overview = client.get("/api/v1/overview").json()
    assert overview["stats"]["totalSources"] == 5
    assert overview["stats"]["totalRelationships"] == overview["stats"]["evidenceSupportedRelationships"]

    # Graph contains Rogers Rec IV -> SRM&QA implementation -> CAIB Sec. 5.1 p. 100 assessment
    graph = client.get("/api/v1/graph").json()
    entity_ids = {e["id"] for e in graph["entities"]}
    assert {
        "ENT-REC-RC-IV",
        "ENT-IMPL-SRM-QA",
        "ENT-FIND-CAIB-5-1",
        "ENT-REC-CAIB-R7-5-1",
        "ENT-REC-CAIB-R7-5-2",
    }.issubset(entity_ids)

    caib_finding = client.get("/api/v1/graph/ENT-FIND-CAIB-5-1").json()
    assert caib_finding["entity"]["code"] == "FIND-CAIB-5.1"
    assert len(caib_finding["entity"]["evidenceRefs"]) >= 1
    assert any(ref["pageNumber"] == 100 for ref in caib_finding["entity"]["evidenceRefs"])

    # Sources expose provenance URLs, checksums, and structured chunks with page/section locators
    sources = client.get("/api/v1/sources").json()
    caib_src = next(s for s in sources if s["id"] == "SRC-004")
    assert caib_src["sourceUrl"].endswith("CAIBreportv1.pdf")
    assert len(caib_src["checksumSha256"]) == 64
    assert any(
        ch["pageNumber"] == 100 and ch["chapterSection"] == "Chapter 5, Section 5.1"
        for ch in caib_src["chunks"]
    )

    # Timeline & Insights expose real chronological chain and analyst_synthesis classification
    timeline = client.get("/api/v1/timeline").json()
    assert len(timeline) == 7
    assert timeline[0]["timestamp"] >= timeline[-1]["timestamp"]

    insights = client.get("/api/v1/insights").json()
    assert all(i["evidenceClassification"] == "analyst_synthesis" for i in insights)
    assert any("100" in (i["newEvidence"].get("pageRef") or "") for i in insights)

    workspace = client.get("/api/v1/workspace").json()
    assert set(workspace) == {"organization", "organizations", "sources", "insights"}
    assert all(not source["chunks"] and not source["rawExcerpt"] for source in workspace["sources"])
    main_finding = next(finding for finding in workspace["insights"] if finding["id"] == "INS-001")
    assert [item["evidenceClassification"] for item in main_finding["evidence"]] == [
        "formal_recommendation", "documented_implementation", "investigation_finding",
    ]
    for item in main_finding["evidence"]:
        source = client.get(f"/api/v1/sources/{item['sourceId']}").json()
        passage = next(chunk for chunk in source["chunks"] if chunk["id"] == item["sourceChunkId"])
        assert item["excerpt"] == passage["content"]
        assert item["verbatim"] and passage["verbatim"]
    assert main_finding["evidence"][-1]["pageNumber"] == 100
    assert main_finding["evidence"][-1]["pdfPage"] == 101
    assert client.get("/api/v1/workspace?organizationId=org-isolated-secondary").status_code == 403

    # Authorized owner updates insight status; attribution recorded server-side
    patch_res = client.patch(
        "/api/v1/insights/INS-001",
        json={"status": "reviewed"},
        headers=headers,
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["reviewedBy"] == "Case Researcher"

    # Org isolation: unauthorized secondary org returns 403
    assert client.get("/api/v1/graph?organizationId=org-isolated-secondary").status_code == 403

    # Viewer receives 403 on insight mutation
    with TestClient(client.app) as viewer_client:
        v_login = viewer_client.post(
            "/api/v1/auth/login",
            json={"email": "viewer@case.test", "password": STRONG_PASSWORD},
            headers={"Origin": TRUSTED_ORIGIN},
        )
        assert v_login.status_code == 200
        v_res = viewer_client.patch(
            "/api/v1/insights/INS-002",
            json={"status": "reviewed"},
            headers={
                "Origin": TRUSTED_ORIGIN,
                "X-CSRF-Token": v_login.json()["csrfToken"],
            },
        )
        assert v_res.status_code == 403


def test_dev_database_has_real_case_study_and_zero_nexora_rows() -> None:
    """Read-only check verifying institutional_memory contains the real dataset and zero Nexora rows."""
    settings = Settings()
    if settings.database_url is None:
        pytest.skip("DATABASE_URL not set")
    dev_url = settings.database_url.get_secret_value()
    engine = create_engine(dev_url, pool_pre_ping=True, future=True)
    try:
        with engine.connect() as conn:
            org_ids = {
                row[0]
                for row in conn.execute(text("SELECT id FROM organizations")).fetchall()
            }
            assert "org-nexora" not in org_ids
            assert "org-space-shuttle-case-study" in org_ids

            rel_gaps = conn.execute(
                text(
                    "SELECT COUNT(*) FROM relationships r "
                    "WHERE r.evidence_status = 'supported' "
                    "AND NOT EXISTS ("
                    "  SELECT 1 FROM relationship_evidence re "
                    "  WHERE re.relationship_id = r.id AND re.source_chunk_id IS NOT NULL"
                    ")"
                )
            ).scalar_one()
            assert rel_gaps == 0

            ins_bad_class = conn.execute(
                text(
                    "SELECT COUNT(*) FROM memory_insights "
                    "WHERE evidence_classification <> 'analyst_synthesis'"
                )
            ).scalar_one()
            assert ins_bad_class == 0
    finally:
        engine.dispose()


def test_find_passages_in_public_records_without_a_model(
    case_study_client: tuple[TestClient, sessionmaker[Session], dict[str, str]],
) -> None:
    client, _, headers = case_study_client
    response = client.post("/api/v1/memory/compare", headers=headers, json={
        "question": "Did NASA’s new safety office get the authority it was meant to have?",
        "sourceIds": ["SRC-002", "SRC-003", "SRC-004"],
    })
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["outcome"] == "passages"
    assert {passage["sourceId"] for passage in result["passages"]} == {"SRC-002", "SRC-003", "SRC-004"}
    assert all(passage["verbatim"] for passage in result["passages"])
    assert result["stages"] == []
