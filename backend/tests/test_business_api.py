"""PostgreSQL-backed FastAPI business endpoint integration tests."""

from collections.abc import Generator
from hashlib import sha256
from io import BytesIO
from urllib.parse import urlparse, urlunparse

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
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
from tests.fixtures import seed_test_workspace

TEST_ORIGIN = "http://127.0.0.1:5173"
TEST_PEPPER = "dedicated-business-test-pepper-value"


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
    assert final_db.endswith("_test"), (
        f"Refusing to run destructive test cleanup against non-test DB '{final_db}'."
    )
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
            seed_test_workspace(session)
            session.add(
                User(
                    id="usr-owner-alpha",
                    email="owner@alpha.test",
                    full_name="Alex Taylor",
                    password_hash=hash_password("correct-horse-battery-staple"),
                    is_active=True,
                )
            )
            session.flush()
            session.add(
                OrganizationMembership(
                    id="mem-owner-alpha",
                    user_id="usr-owner-alpha",
                    organization_id="org-alpha-test",
                    role="owner",
                )
            )

    test_settings = Settings(
        _env_file=None,
        database_url=test_db_url,
        login_rate_limit_pepper=TEST_PEPPER,
        max_upload_size_mb=1,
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
                "email": "owner@alpha.test",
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
    assert org["id"] == "org-alpha-test"
    assert org["name"] == "Alpha Engineering Archive"
    assert "isDemo" not in org

    # Unknown or unauthorized org IDs return uniform 403 Forbidden (no existence leak)
    missing_org = client.get("/api/v1/organization?organizationId=org-unknown")
    assert missing_org.status_code == 403

    ov_res = client.get("/api/v1/overview")
    assert ov_res.status_code == 200
    ov = ov_res.json()
    assert ov["organization"]["id"] == "org-alpha-test"
    assert ov["stats"] == {
        "totalEntities": 4,
        "totalRelationships": 3,
        "evidenceSupportedRelationships": 1,
        "totalSources": 2,
        "totalEvents": 2,
        "openInsights": 1,
    }
    assert len(ov["entities"]) == 4
    assert len(ov["relationships"]) == 3
    assert len(ov["sources"]) == 2
    assert len(ov["events"]) == 2
    assert len(ov["insights"]) == 2


def test_graph_entity_detail_neighborhood_and_evidence_serialization(
    seeded_client: tuple[TestClient, sessionmaker[Session], dict[str, str]],
) -> None:
    client, _, _ = seeded_client

    graph_res = client.get("/api/v1/graph")
    assert graph_res.status_code == 200
    graph = graph_res.json()
    assert len(graph["entities"]) == 4
    assert len(graph["relationships"]) == 3

    ent_1 = next(e for e in graph["entities"] if e["id"] == "ENT-1")
    assert ent_1["layoutHint"] == {"x": 200.0, "y": 150.0}
    assert len(ent_1["evidenceRefs"]) >= 1
    assert "evidenceRefs" not in ent_1["metadata"]

    rels_by_id = {r["id"]: r for r in graph["relationships"]}
    rel_1 = rels_by_id["REL-1"]
    assert rel_1["sourceId"] == "ENT-1"
    assert rel_1["targetId"] == "ENT-2"
    assert rel_1["reviewStatus"] == "verified"
    assert rel_1["evidenceStatus"] == "supported"
    assert rel_1["confidence"] is None
    assert rel_1["evidenceRef"] is not None
    assert rel_1["evidenceRef"]["evidenceClassification"] == "documented_fact"
    assert rel_1["evidenceRef"]["pageNumber"] == 14

    assert rels_by_id["REL-2"]["evidenceStatus"] == "missing"
    assert rels_by_id["REL-2"]["evidenceRef"] is None
    assert rels_by_id["REL-3"]["evidenceStatus"] == "unavailable"
    assert rels_by_id["REL-3"]["evidenceRef"] is None

    detail_res = client.get("/api/v1/graph/ENT-1")
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["entity"]["id"] == "ENT-1"
    assert any(
        c["entity"]["id"] == "ENT-2" and c["direction"] == "outgoing"
        for c in detail["connectedEntities"]
    )
    assert any(d["id"] == "ENT-4" for d in detail["supportingDocuments"])

    assert client.get("/api/v1/graph/NON-EXISTENT").status_code == 404
    assert client.get("/api/v1/graph/NON-EXISTENT/neighborhood").status_code == 404

    nb_res = client.get("/api/v1/graph/ENT-1/neighborhood")
    assert nb_res.status_code == 200
    nb_ids = {e["id"] for e in nb_res.json()["entities"]}
    assert {"ENT-1", "ENT-2", "ENT-4"}.issubset(nb_ids)


def test_sources_listing_and_filters(
    seeded_client: tuple[TestClient, sessionmaker[Session], dict[str, str]],
) -> None:
    client, _, _ = seeded_client

    all_res = client.get("/api/v1/sources")
    assert all_res.status_code == 200
    sources = all_res.json()
    assert len(sources) == 2
    assert all(s["uploadedAt"].endswith("Z") and "T" in s["uploadedAt"] for s in sources)

    failed = client.get("/api/v1/sources?status=failed").json()
    assert len(failed) == 1
    assert failed[0]["id"] == "SRC-T2"
    assert failed[0]["errorMessage"]

    completed = client.get("/api/v1/sources?fileType=pdf&department=Safety%20Oversight").json()
    assert len(completed) == 1
    assert completed[0]["id"] == "SRC-T1"
    assert len(completed[0]["chunks"]) == 2
    assert completed[0]["chunks"][0]["pageNumber"] == 14


def test_timeline_ordering_and_filtering(
    seeded_client: tuple[TestClient, sessionmaker[Session], dict[str, str]],
) -> None:
    client, _, _ = seeded_client

    res = client.get("/api/v1/timeline")
    assert res.status_code == 200
    events = res.json()
    assert len(events) == 2
    assert events[0]["id"] == "EVT-2"
    assert events[-1]["id"] == "EVT-1"

    filtered = client.get("/api/v1/timeline?department=Audit&eventType=assumption&search=Dual")
    assert filtered.status_code == 200
    f_events = filtered.json()
    assert len(f_events) == 1
    assert f_events[0]["primaryEntityId"] == "ENT-3"
    assert "ENT-2" in f_events[0]["relatedEntityIds"]


def test_insights_listing_and_persistent_status_update(
    seeded_client: tuple[TestClient, sessionmaker[Session], dict[str, str]],
) -> None:
    client, _, mutation_headers = seeded_client

    insights = client.get("/api/v1/insights").json()
    assert len(insights) == 2
    assert all(i["evidenceClassification"] == "analyst_synthesis" for i in insights)

    open_res = client.get("/api/v1/insights?status=open")
    assert open_res.status_code == 200
    assert len(open_res.json()) == 1

    patch_res = client.patch(
        "/api/v1/insights/INS-1",
        json={"status": "reviewed", "reviewedBy": "Spoofed Name"},
        headers=mutation_headers,
    )
    assert patch_res.status_code == 200
    updated = patch_res.json()
    assert updated["status"] == "reviewed"
    assert updated["reviewedBy"] == "Alex Taylor"
    assert updated["reviewedAt"] is not None

    verify_res = client.get("/api/v1/insights?status=reviewed")
    assert [i["id"] for i in verify_res.json()] == ["INS-1"]

    assert (
        client.patch(
            "/api/v1/insights/INS-1",
            json={"status": "invalid"},
            headers=mutation_headers,
        ).status_code
        == 422
    )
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
    now = utc_now()
    with session_factory() as session:
        with session.begin():
            session.add(
                Organization(
                    id="org-other",
                    name="Other Org",
                    slug="other-org",
                    description="Isolated tenant",
                    metadata_={"region": "Berlin, DE"},
                )
            )
            session.flush()
            session.add(
                Entity(
                    id="OTH-1",
                    organization_id="org-other",
                    type="decision",
                    name="Other Decision",
                    code="OTH-1",
                    department="Engineering",
                    metadata_={},
                )
            )
            session.add(
                Source(
                    id="OTH-SRC-1",
                    organization_id="org-other",
                    name="Other Doc",
                    file_type="TXT",
                    department="Engineering",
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
                    department="Engineering",
                    metadata_={},
                )
            )
            session.add(
                MemoryInsight(
                    id="OTH-INS-1",
                    organization_id="org-other",
                    type="Audit Check",
                    evidence_classification="analyst_synthesis",
                    status="open",
                    severity="low",
                    title="Other Insight",
                    description="Isolated insight",
                    metadata_={},
                )
            )
            session.flush()
            session.add(EventEntity(event_id="OTH-EVT-1", entity_id="OTH-1", role="primary"))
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

    alpha_graph = client.get("/api/v1/graph?organizationId=org-alpha-test").json()
    assert all(e["id"] != "OTH-1" for e in alpha_graph["entities"])
    assert client.get("/api/v1/graph/OTH-1?organizationId=org-alpha-test").status_code == 404
    assert (
        client.patch(
            "/api/v1/insights/OTH-INS-1?organizationId=org-alpha-test",
            json={"status": "reviewed"},
            headers=mutation_headers,
        ).status_code
        == 404
    )
    assert client.get("/api/v1/graph?organizationId=org-other").status_code == 403

    with session_factory() as session:
        with session.begin():
            session.add(
                OrganizationMembership(
                    id="mem-owner-other",
                    user_id="usr-owner-alpha",
                    organization_id="org-other",
                    role="viewer",
                )
            )

    other_graph = client.get("/api/v1/graph?organizationId=org-other").json()
    assert [e["id"] for e in other_graph["entities"]] == ["OTH-1"]

    assert (
        client.post(
            "/api/v1/memory/ask?organizationId=org-alpha-test",
            json={"question": "Summarize oversight history."},
            headers=mutation_headers,
        ).status_code
        == 501
    )
    assert client.post(
        "/api/v1/sources/upload?organizationId=org-other",
        files={"file": ("note.txt", b"Record content")},
        headers=mutation_headers,
    ).status_code == 403


def test_source_upload_persists_original_and_extracts_text(
    seeded_client: tuple[TestClient, sessionmaker[Session], dict[str, str]],
) -> None:
    client, _, headers = seeded_client
    original = "දත්ත\nSource record.\n".encode()
    url = "/api/v1/sources/upload"

    response = client.post(
        url,
        files={"file": ("review.txt", original, "text/plain")},
        data={"department": "Engineering", "organizationId": "org-alpha-test"},
        headers=headers,
    )
    assert response.status_code == 201
    uploaded = response.json()
    assert uploaded["checksumSha256"] == sha256(original).hexdigest()
    assert uploaded["department"] == "Engineering"
    assert uploaded["uploadedBy"] == "Alex Taylor"
    assert uploaded["hasOriginal"] is True
    assert uploaded["status"] == "completed"
    assert not uploaded["chunks"]

    source_id = uploaded["id"]
    detail = client.get(f"/api/v1/sources/{source_id}").json()
    assert [chunk["content"] for chunk in detail["chunks"]] == ["දත්ත\nSource record."]
    assert detail["chunks"][0]["pageNumber"] is None

    download = client.get(f"/api/v1/sources/{source_id}/original")
    assert download.status_code == 200
    assert download.content == original
    assert "attachment" in download.headers["Content-Disposition"]
    assert client.get(f"/api/v1/sources/{source_id}/original?organizationId=other").status_code == 403

    repeat = client.post(
        url, files={"file": ("copy.txt", original)}, headers=headers,
    )
    assert repeat.status_code == 201
    assert repeat.json()["id"] == source_id
    assert repeat.json()["filename"] == "review.txt"
    overview = client.get("/api/v1/overview").json()
    uploads = [source for source in overview["sources"] if source["hasOriginal"]]
    assert [source["id"] for source in uploads] == [source_id]
    assert not uploads[0]["chunks"]
    listed = next(source for source in client.get("/api/v1/sources").json() if source["id"] == source_id)
    assert not listed["chunks"]


def test_source_upload_reads_pdf_pages_and_preserves_csv_text(
    seeded_client: tuple[TestClient, sessionmaker[Session], dict[str, str]],
) -> None:
    client, _, headers = seeded_client
    writer = PdfWriter()
    font = DictionaryObject(
        {NameObject("/Type"): NameObject("/Font"), NameObject("/Subtype"): NameObject("/Type1"),
         NameObject("/BaseFont"): NameObject("/Helvetica")}
    )
    for text in [b"First decision", b"Later review"]:
        page = writer.add_blank_page(width=200, height=200)
        page[NameObject("/Resources")] = DictionaryObject(
            {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})}
        )
        stream = DecodedStreamObject()
        stream.set_data(b"BT /F1 12 Tf 10 20 Td (" + text + b") Tj ET")
        page[NameObject("/Contents")] = stream
    buffer = BytesIO()
    writer.write(buffer)

    for name, contents, expected in [
        ("notes.PDF", buffer.getvalue(), [(1, "First decision"), (2, "Later review")]),
        ("records.csv", b"date,decision\n2026-12-03,proceed", [(None, "date,decision\n2026-12-03,proceed")]),
    ]:
        result = client.post("/api/v1/sources/upload", files={"file": (name, contents)}, headers=headers)
        assert result.status_code == 201, result.text
        source_id = result.json()["id"]
        detail = client.get(f"/api/v1/sources/{source_id}").json()
        assert [(chunk["pageNumber"], chunk["content"]) for chunk in detail["chunks"]] == expected


def test_upload_errors_do_not_create_source_records(
    seeded_client: tuple[TestClient, sessionmaker[Session], dict[str, str]],
) -> None:
    client, _, headers = seeded_client
    url = "/api/v1/sources/upload"
    for name, contents, expected in [
        ("bad.docx", b"Unsupported file", 415),
        ("empty.txt", b"    ", 422),
        ("garbled.txt", b"\xff", 422),
        ("broken.pdf", b"%PDF-invalid", 422),
        ("oversized.txt", b"x" * (1024 * 1024 + 1), 413),
    ]:
        result = client.post(url, files={"file": (name, contents)}, headers=headers)
        assert result.status_code == expected, result.text
    assert client.post(url, files={"file": ("note.txt", b"Hello")}).status_code == 403
    assert client.post(url, headers=headers).status_code == 422
    sources = client.get("/api/v1/sources").json()
    assert not any(source["hasOriginal"] for source in sources)


def test_comparison_uses_scoped_uploads_and_validates_model_citations(seeded_client, monkeypatch):
    import httpx
    from app.api.v1 import memory
    from app.schemas.comparison import DraftComparison

    client, _, headers = seeded_client
    upload = client.post("/api/v1/sources/upload", headers=headers, files={
        "file": ("handover.txt", b"The rollout review recommended a fast rollback and the team added a rollback step."),
    })
    assert upload.status_code == 201
    source_id = upload.json()["id"]
    url = "/api/v1/memory/compare"
    payload = {"question": "What was recommended for rollout rollback?", "sourceIds": [source_id]}

    preview = client.post(url, headers=headers, json=payload)
    assert preview.status_code == 200, preview.text
    result = preview.json()
    assert result["outcome"] == "passages" and not result["canCompare"]
    [passage] = result["passages"]
    assert passage["sourceId"] == source_id and "rollback step" in passage["excerpt"]
    assert client.post(url, headers=headers, json={**payload, "mode": "compare"}).status_code == 503
    assert client.post(url, headers=headers, json={**payload, "sourceIds": [source_id, "unavailable"]}).status_code == 404
    assert client.post(url, json=payload).status_code == 403

    settings = client.app.dependency_overrides[get_settings]()
    client.app.dependency_overrides[get_settings] = lambda: Settings(
        _env_file=None,
        database_url=settings.database_url.get_secret_value(),
        login_rate_limit_pepper=TEST_PEPPER,
        gemini_api_key="unit-test-only",
    )
    seen = []
    citation = passage["sourceChunkId"]

    def compare(key, model, question, passages):
        assert key == "unit-test-only"
        assert question == payload["question"]
        assert [item.source_chunk_id for item in passages] == [citation]
        seen.append(model)
        return DraftComparison.model_validate({
            "outcome": "insufficient_evidence",
            "stages": [
                {"stage": "recommended", "claim": "The rollout review called for a fast rollback.", "chunkIds": [citation]},
                {"stage": "implemented", "claim": "The team added a rollback step.", "chunkIds": [citation]},
                {"stage": "later_finding", "claim": None, "chunkIds": []},
            ],
        })

    monkeypatch.setattr(memory, "request_comparison", compare)
    answer = client.post(url, headers=headers, json={**payload, "mode": "compare"})
    assert answer.status_code == 200, answer.text
    assert answer.json()["stages"][0]["citations"] == [passage]
    assert answer.json()["stages"][2]["citations"] == []
    assert len(seen) == 1

    empty = client.post(url, headers=headers, json={
        **payload, "mode": "compare", "question": "quasars nebulae",
    })
    assert empty.status_code == 200 and empty.json()["outcome"] == "insufficient_evidence"
    assert empty.json()["passages"] == [] and len(seen) == 1

    def unknown_citation(*args):
        draft = compare(*args)
        draft.stages[0].chunk_ids = [citation + 50_000]
        return draft

    monkeypatch.setattr(memory, "request_comparison", unknown_citation)
    assert client.post(url, headers=headers, json={**payload, "mode": "compare"}).status_code == 502

    def timed_out(*_):
        raise httpx.ReadTimeout("unit test")

    monkeypatch.setattr(memory, "request_comparison", timed_out)
    assert client.post(url, headers=headers, json={**payload, "mode": "compare"}).status_code == 504


def test_document_and_finding_management_preserves_referenced_passages(seeded_client):
    client, _, headers = seeded_client
    uploaded = client.post("/api/v1/sources/upload", headers=headers, files={
        "file": ("procedure.txt", b"Procedure: archive old records. " * 100),
    }).json()
    source_id = uploaded["id"]
    source_url = f"/api/v1/sources/{source_id}"
    chunks = client.get(source_url).json()["chunks"]
    ids = [item["id"] for item in chunks]
    assert len(ids) > 1

    created = client.post("/api/v1/insights", headers=headers, json={
        "title": "Review old records", "summary": "Archive old records.", "chunkIds": ids,
    })
    assert created.status_code == 201, created.text
    finding_url = f"/api/v1/insights/{created.json()['id']}"
    assert {item["sourceChunkId"] for item in created.json()["evidence"]} == set(ids)
    invalid = client.put(finding_url, headers=headers, json={
        "title": "Invalid source", "summary": "Must not write.", "chunkIds": [9999999],
    })
    assert invalid.status_code == 400
    assert client.get(finding_url).json()["title"] == "Review old records"

    assert client.patch(source_url, headers=headers, json={"title": "Records procedure"}).json()["title"] == "Records procedure"
    archived = client.delete(source_url, headers=headers).json()
    assert archived["archivedAt"]
    assert source_id not in [item["id"] for item in client.get("/api/v1/sources").json()]
    assert client.get(source_url).json()["chunks"][0]["id"] == ids[0]
    assert client.get(finding_url).json()["evidence"][0]["sourceId"] == source_id
    assert not client.post("/api/v1/memory/compare", headers=headers, json={
        "question": "archive records", "sourceIds": [source_id],
    }).json()["passages"]
    assert client.patch(source_url, headers=headers, json={"archived": False}).json()["archivedAt"] is None
    assert client.patch(finding_url, headers=headers, json={"status": "reviewed"}).json()["status"] == "reviewed"
    edited = client.put(finding_url, headers=headers, json={
        "title": "Records review", "summary": "Edited summary.", "chunkIds": ids,
    }).json()
    assert edited["status"] == "open"
    assert client.delete(finding_url, headers=headers).json()["archivedAt"]
    assert client.post(f"{finding_url}/restore", headers=headers).json()["archivedAt"] is None


def test_browser_creates_multiple_workspaces_owned_by_requester(seeded_client):
    client, _, headers = seeded_client
    first = client.post("/api/v1/organization", headers=headers, json={"name": "Operations"})
    second = client.post("/api/v1/organization", headers=headers, json={"name": "Operations"})
    assert first.status_code == second.status_code == 201
    assert first.json()["id"] != second.json()["id"]
    user = client.get("/api/v1/auth/me").json()["user"]
    owner_ids = {m["organizationId"] for m in user["memberships"] if m["role"] == "owner"}
    assert first.json()["id"] in owner_ids and second.json()["id"] in owner_ids
