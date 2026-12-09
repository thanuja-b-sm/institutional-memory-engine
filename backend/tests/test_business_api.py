"""PostgreSQL-backed FastAPI business endpoint integration tests."""

from collections.abc import Generator
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from hashlib import sha256
from io import BytesIO
from json import loads
from threading import Event
from time import monotonic, sleep
from urllib.parse import urlparse, urlunparse

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import REPO_ROOT, Settings, get_settings
from app.core.database import get_db
from app.core.security import hash_password
from app.main import create_application
from app.models import ExtractionRevision, InsightEvidence, Organization, OrganizationMembership, Source, SourceChunk, User
from app.services.evidence_storage import StorageError, evidence_storage
from app.services.source_ingestion import save_evidence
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
    test_db_url: str, tmp_path,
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
        evidence_directory=tmp_path / "originals",
        trace_log_file=tmp_path / "request-trace.log",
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


def test_organization_and_workspace_endpoints(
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

    response = client.get("/api/v1/workspace")
    assert response.status_code == 200
    workspace = response.json()
    assert workspace["organization"]["id"] == "org-alpha-test"
    assert set(workspace) == {"organization", "organizations", "sources", "insights"}
    assert len(workspace["sources"]) == 2
    assert all(not source["chunks"] for source in workspace["sources"])
    assert len(workspace["insights"]) == 2


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/api/v1/overview"),
        ("GET", "/api/v1/graph"),
        ("GET", "/api/v1/graph/ENT-1"),
        ("GET", "/api/v1/graph/ENT-1/neighborhood"),
        ("GET", "/api/v1/timeline"),
        ("POST", "/api/v1/memory/compare"),
        ("POST", "/api/v1/memory/ask"),
    ],
)
def test_retired_routes_are_unregistered(method, path):
    with TestClient(create_application(Settings(_env_file=None))) as client:
        assert client.request(method, path).status_code == 404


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


def test_search_and_evidence_access_are_workspace_scoped(seeded_client, tmp_path):
    client, session_factory, headers = seeded_client
    with session_factory.begin() as session:
        session.add(Organization(id="org-other", name="Other workspace", slug="other"))
    with session_factory() as session:
        settings = Settings(_env_file=None, evidence_directory=tmp_path / "originals")
        source_id, _ = save_evidence(
            session, storage=evidence_storage(settings), settings=settings,
            organization_id="org-other",
            uploaded_by="usr-owner-alpha",
            filename="inspection.txt",
            department=None,
            stream=BytesIO(b"Inspect the loading gate before dispatch."),
        )

    search_url = "/api/v1/memory/search"
    payload = {"question": "loading gate", "sourceIds": [source_id]}
    assert client.post(search_url, headers=headers, json={
        **payload, "organizationId": "org-alpha-test",
    }).status_code == 404
    assert client.post(search_url, headers=headers, json={
        **payload, "organizationId": "org-other",
    }).status_code == 403
    source_url = f"/api/v1/sources/{source_id}"
    assert client.get(source_url + "/original?organizationId=org-alpha-test").status_code == 404
    assert client.get(source_url + "?organizationId=org-other").status_code == 403

    with session_factory.begin() as session:
        session.add(OrganizationMembership(
            id="mem-owner-other",
            user_id="usr-owner-alpha",
            organization_id="org-other",
            role="viewer",
        ))

    response = client.post(search_url, headers=headers, json={
        **payload, "organizationId": "org-other",
    })
    assert response.status_code == 200
    [passage] = response.json()["passages"]
    assert passage["sourceId"] == source_id
    assert client.get(source_url + "/original?organizationId=org-other").content == b"Inspect the loading gate before dispatch."
    assert client.post(
        "/api/v1/sources/upload",
        data={"organizationId": "org-other"},
        files={"file": ("note.txt", b"Record content")},
        headers=headers,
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
    assert repeat.status_code == 200
    assert repeat.json()["id"] == source_id
    assert repeat.json()["filename"] == "review.txt"
    workspace = client.get("/api/v1/workspace").json()
    uploads = [source for source in workspace["sources"] if source["hasOriginal"]]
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
        chunk = detail["chunks"][-1]
        citation = client.get(f"/api/v1/sources/{source_id}/passages/{chunk['id']}?organizationId=org-alpha-test").json()
        assert citation["passage"]["excerpt"] == chunk["content"]
        assert citation["passage"]["locator"] == chunk["locator"]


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


def test_search_returns_citations_for_new_uploads(seeded_client):
    client, _, headers = seeded_client
    upload = client.post("/api/v1/sources/upload", headers=headers, files={
        "file": ("handover.txt", b"The closing checklist requires a signed handover."),
    })
    assert upload.status_code == 201
    source_id = upload.json()["id"]
    url = "/api/v1/memory/search"
    payload = {"question": "closing handover", "sourceIds": [source_id]}

    response = client.post(url, headers=headers, json=payload)
    assert response.status_code == 200, response.text
    assert set(response.json()) == {"passages"}
    [passage] = response.json()["passages"]
    source = client.get(f"/api/v1/sources/{source_id}").json()
    [chunk] = source["chunks"]
    assert passage["sourceId"] == source_id
    assert passage["sourceChunkId"] == chunk["id"]
    assert passage["excerpt"] == chunk["content"]
    assert client.post(url, headers=headers, json={
        **payload, "question": "quasars nebulae",
    }).json() == {"passages": []}
    assert client.post(url, headers=headers, json={
        **payload, "sourceIds": [source_id] * 9,
    }).status_code == 422
    assert client.post(url, json=payload).status_code == 403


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
    assert created.json()["department"] == "Unassigned"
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
    assert not client.post("/api/v1/memory/search", headers=headers, json={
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


def test_citation_pins_the_passage_and_its_revision(seeded_client, monkeypatch):
    client, sessions, headers = seeded_client
    original = ("Start here\n\n" + "Required supervision " * 150 + "\n\nEnd here").encode()
    source_id = client.post("/api/v1/sources/upload", headers=headers, files={
        "file": ("procedure.txt", original),
    }).json()["id"]
    source_url = f"/api/v1/sources/{source_id}"
    first, cited, following, last = client.get(source_url).json()["chunks"]
    chunk_id = cited["id"]
    passage_url = f"{source_url}/passages/{chunk_id}?organizationId=org-alpha-test"
    payload = {"title": "Verify supervision", "summary": "Supervision is required.", "chunkIds": [chunk_id]}
    finding = client.post("/api/v1/insights", headers=headers, json=payload).json()
    assert finding["evidence"][0]["locator"] == {"kind": "line", "start": 3, "end": 3}
    response = client.get(passage_url)
    assert response.headers["cache-control"] == "private, no-store"
    detail = response.json()
    assert not detail["superseded"]
    assert detail["passage"]["organizationId"] == "org-alpha-test"
    assert detail["passage"]["excerpt"] == cited["content"]
    assert detail["previous"]["sourceChunkId"] == first["id"]
    assert detail["following"]["sourceChunkId"] == following["id"]
    assert detail["passage"]["locator"] == detail["following"]["locator"]
    assert client.get(f"{source_url}/passages/{chunk_id}").status_code == 422
    mismatch = client.get(passage_url.replace(source_id, "SRC-T1"))
    assert mismatch.status_code == 404 and mismatch.headers["cache-control"] == "private, no-store"
    assert client.get(passage_url.replace("org-alpha-test", "org-beta-test")).status_code == 403
    workspace = client.post("/api/v1/organization", headers=headers, json={"name": "Other workspace"}).json()
    assert client.get(passage_url.replace("org-alpha-test", workspace["id"])).status_code == 404
    assert client.get(passage_url.replace(f"/{chunk_id}?", f"/{last['id']}?")).json()["following"] is None

    with sessions.begin() as db:
        db.get(ExtractionRevision, detail["passage"]["revisionId"]).superseded_at = datetime.now(timezone.utc)
        db.flush()
        revision = ExtractionRevision(source_id=source_id, pipeline_version="test")
        db.add(revision)
        db.flush()
        db.add(SourceChunk(source_id=source_id, revision_id=revision.id, chunk_index=0, content="Updated supervision."))
        link = db.get(InsightEvidence, finding["evidence"][0]["id"])
        with pytest.raises(IntegrityError), db.begin_nested():
            link.source_id = "SRC-T1"
            db.flush()
        with pytest.raises(IntegrityError), db.begin_nested():
            link.organization_id = workspace["id"]
            db.flush()
        db.add(InsightEvidence(
            organization_id="org-alpha-test", insight_id=finding["id"], source_id="SRC-T1",
            evidence_role="contextual", excerpt="Legacy document reference.",
        ))

    old = client.get(passage_url).json()
    assert old["superseded"]
    assert old["passage"] == detail["passage"] and old["following"] == detail["following"]
    assert client.post("/api/v1/insights?organizationId=org-alpha-test", headers=headers, json=payload).status_code == 400
    search = {"organizationId": "org-alpha-test", "question": "supervision", "sourceIds": [source_id]}
    passages = client.post("/api/v1/memory/search", headers=headers, json=search).json()["passages"]
    assert [passage["excerpt"] for passage in passages] == ["Updated supervision."]
    scope = "organizationId=org-alpha-test"
    assert client.delete(f"{source_url}?{scope}", headers=headers).status_code == 200
    assert client.get(passage_url).json()["source"]["archivedAt"]
    assert client.get(f"{source_url}/original?{scope}").content == original
    assert not client.post("/api/v1/memory/search", headers=headers, json=search).json()["passages"]
    finding = client.get(f"/api/v1/insights/{finding['id']}?{scope}").json()
    assert any(item["sourceChunkId"] == chunk_id for item in finding["evidence"])
    assert any(item["sourceChunkId"] is None and item["excerpt"] == "Legacy document reference."
               for item in finding["evidence"])

    def unavailable(*_args):
        raise StorageError("temporary")

    with monkeypatch.context() as patch:
        patch.setattr("app.services.evidence_storage.LocalEvidenceStorage.open", unavailable)
        assert client.get(f"{source_url}/original?{scope}").status_code == 503
        assert client.get(passage_url).status_code == 200
    assert client.get(f"{source_url}/original?{scope}").content == original


def test_finding_attachment_rechecks_eligibility_after_archive_lock(seeded_client):
    client, sessions, headers = seeded_client
    source = client.post("/api/v1/sources/note", headers=headers, json={
        "title": "Procedure", "text": "Inspect before release.",
    }).json()
    chunk = client.get(f"/api/v1/sources/{source['id']}").json()["chunks"][0]
    with ThreadPoolExecutor(max_workers=1) as pool:
        with sessions.begin() as db:
            blocker_pid = db.scalar(text("SELECT pg_backend_pid()"))
            db.get(Source, source["id"]).archived_at = datetime.now(timezone.utc)
            db.flush()
            attachment = pool.submit(client.post, "/api/v1/insights", headers=headers, json={
                "title": "Verify procedure", "summary": "Inspect before release.", "chunkIds": [chunk["id"]],
            })
            deadline = monotonic() + 5
            with sessions() as monitor:
                while True:
                    # The request may open its database connection after the observer's first snapshot.
                    monitor.execute(text("SELECT pg_stat_clear_snapshot()"))
                    if monitor.scalar(text("""
                        SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE :pid = ANY(pg_blocking_pids(pid)))
                    """), {"pid": blocker_pid}):
                        break
                    assert not attachment.done() and monotonic() < deadline, "Attachment did not wait for archive"
                    sleep(0.02)
        assert attachment.result(timeout=5).status_code == 400


def test_browser_creates_multiple_workspaces_owned_by_requester(seeded_client):
    client, _, headers = seeded_client
    first = client.post("/api/v1/organization", headers=headers, json={"name": "Operations"})
    second = client.post("/api/v1/organization", headers=headers, json={"name": "Operations"})
    assert first.status_code == second.status_code == 201
    assert first.json()["id"] != second.json()["id"]
    user = client.get("/api/v1/auth/me").json()["user"]
    owner_ids = {m["organizationId"] for m in user["memberships"] if m["role"] == "owner"}
    assert first.json()["id"] in owner_ids and second.json()["id"] in owner_ids


def test_workspace_management_applies_to_existing_sessions(seeded_client):
    owner, sessions, headers = seeded_client
    with sessions.begin() as db:
        db.add(User(id="usr-w01", email="teammate@example.test", full_name="Teammate",
                    password_hash=hash_password("correct-horse-battery-staple"), is_active=True))

    base = "/api/v1/organization/org-alpha-test"
    members = f"{base}/members"
    renamed = owner.patch(base, json={"name": "  Dispatch  "}, headers=headers)
    assert renamed.status_code == 200
    workspace = owner.get("/api/v1/workspace").json()
    assert workspace["organization"]["name"] == workspace["organizations"][0]["name"] == "Dispatch"
    assert owner.patch(base, json={"name": "  "}, headers=headers).status_code == 422
    [owner_row] = owner.get(members).json()["members"]
    assert owner.patch(f"{members}/{owner_row['id']}", json={"role": "viewer"}, headers=headers).status_code == 403
    assert owner.delete(f"{members}/{owner_row['id']}", headers=headers).status_code == 403
    assert owner.post(members, json={"role": "viewer", "email": "missing@example.test"}, headers=headers).status_code == 404
    assert owner.post(members, json={"role": "owner", "email": "teammate@example.test"}, headers=headers).status_code == 422

    upload = owner.post("/api/v1/sources/upload", files={"file": ("dispatch.txt", b"Dispatch sign-off checklist.")}, headers=headers)
    source_id = upload.json()["id"]
    source = f"/api/v1/sources/{source_id}?organizationId=org-alpha-test"
    original = f"/api/v1/sources/{source_id}/original?organizationId=org-alpha-test"
    search = {"organizationId": "org-alpha-test", "question": "dispatch checklist", "sourceIds": [source_id]}
    passage = owner.post("/api/v1/memory/search", json=search, headers=headers).json()["passages"][0]
    citation = f"/api/v1/sources/{source_id}/passages/{passage['sourceChunkId']}?organizationId=org-alpha-test"
    finding = owner.post("/api/v1/insights", headers=headers, json={
        "title": "Dispatch", "summary": "Sign off.", "chunkIds": [passage["sourceChunkId"]],
    }).json()
    finding_url = f"/api/v1/insights/{finding['id']}?organizationId=org-alpha-test"

    with TestClient(owner.app) as teammate:
        login = teammate.post("/api/v1/auth/login", headers={"Origin": TEST_ORIGIN},
                              json={"email": "teammate@example.test", "password": "correct-horse-battery-staple"})
        assert login.status_code == 200
        teammate_headers = {"Origin": TEST_ORIGIN, "X-CSRF-Token": login.json()["csrfToken"]}
        assert teammate.get("/api/v1/auth/me").json()["user"]["memberships"] == []
        assert teammate.get(source).status_code == 403
        payload = {"email": "Teammate@Example.Test", "role": "viewer"}
        assert owner.post(members, json=payload).status_code == 403
        assigned = owner.post(members, json=payload, headers=headers)
        assert assigned.status_code == 201, assigned.text
        member_id = assigned.json()["id"]
        repeated = owner.post(members, json=payload, headers=headers)
        assert repeated.status_code == 200 and repeated.json()["id"] == member_id
        assert owner.post(members, json={**payload, "role": "member"}, headers=headers).status_code == 409
        assert teammate.get(members).status_code == 403
        assert teammate.get(original).status_code == 200
        assert teammate.get(citation).json()["passage"]["excerpt"] == "Dispatch sign-off checklist."
        assert teammate.get(finding_url).json()["evidence"][0]["sourceChunkId"] == passage["sourceChunkId"]
        assert teammate.post("/api/v1/memory/search", headers=teammate_headers, json=search).status_code == 200
        assert teammate.patch(finding_url, headers=teammate_headers, json={"status": "reviewed"}).status_code == 403
        upload_path = "/api/v1/sources/upload?organizationId=org-alpha-test"
        note = {"file": ("new.txt", b"Secondary note.")}
        assert teammate.post(upload_path, files=note, headers=teammate_headers).status_code == 403

        other = owner.post("/api/v1/organization", headers=headers, json={"name": "Other"}).json()
        assert owner.delete(f"/api/v1/organization/{other['id']}/members/{member_id}", headers=headers).status_code == 404
        assert owner.patch(f"{members}/{member_id}", json={"role": "member"}, headers=headers).status_code == 200
        assert teammate.post(upload_path, files=note, headers=teammate_headers).status_code == 201
        assert owner.delete(f"{members}/{member_id}", headers=headers).status_code == 204
        assert teammate.get("/api/v1/auth/me").json()["user"]["memberships"] == []
        for url in (source, original, finding_url, citation):
            assert teammate.get(url).status_code == 403
        assert teammate.post("/api/v1/memory/search", headers=teammate_headers, json=search).status_code == 403


def test_note_delimited_records_and_archived_duplicates(seeded_client):
    client, _, headers = seeded_client
    note = client.post("/api/v1/sources/note", json={
        "title": "Résumé 📌", "text": "Dispatch sign-off\nClosing record",
    }, headers=headers)
    assert note.status_code == 201, note.text
    source = note.json()
    assert source["intakeOutcome"] == "created"
    source_url = f"/api/v1/sources/{source['id']}"
    original = client.get(f"{source_url}/original")
    assert original.content == b"Dispatch sign-off\nClosing record"
    assert "R%C3%A9sum%C3%A9" in original.headers["content-disposition"]
    assert client.get(source_url).json()["chunks"][0]["locator"] == {"kind": "line", "start": 1, "end": 2}
    assert not client.get(f"{source_url}?includePassages=false").json()["chunks"]
    assert client.delete(source_url, headers=headers).status_code == 200
    repeat = client.post("/api/v1/sources/upload", files={
        "file": ("other.txt", original.content),
    }, headers=headers)
    assert repeat.status_code == 200, repeat.text
    assert repeat.json()["id"] == source["id"]
    assert repeat.json()["archivedAt"]
    archived = client.get("/api/v1/sources/library", params={"q": "Résumé", "archived": "true"}).json()
    assert [entry["id"] for entry in archived["sources"]] == [source["id"]]
    assert archived["policy"]["queueFiles"] == 5

    for idx, (extension, delimiter) in enumerate([("csv", ";"), ("csv", ","), ("tsv", "\t")]):
        contents = f'id{delimiter}note\r\n{idx}{delimiter}"Gate{delimiter}inspection\r\nSigned"'.encode()
        upload = client.post("/api/v1/sources/upload", files={
            "file": (f"records.{extension}", contents),
        }, data={"delimiter": delimiter} if extension == "csv" else {}, headers=headers)
        assert upload.status_code == 201, upload.text
        detail = client.get(f"/api/v1/sources/{upload.json()['id']}").json()
        assert detail["chunks"][0]["locator"] == {"kind": "record", "start": 1, "end": 2}
        assert "Signed" in detail["chunks"][0]["content"]
        results = client.post("/api/v1/memory/search", headers=headers, json={
            "question": "inspection", "sourceIds": [upload.json()["id"]],
        }).json()
        assert results["passages"][0]["locator"]["kind"] == "record"
        passage_id = results["passages"][0]["sourceChunkId"]
        citation = client.get(f"/api/v1/sources/{upload.json()['id']}/passages/{passage_id}?organizationId=org-alpha-test").json()
        assert citation["passage"]["locator"] == {"kind": "record", "start": 1, "end": 2}
        assert "Signed" in citation["passage"]["excerpt"]


def test_chunked_body_limit_and_scanned_pdf_guidance(seeded_client):
    client, _, headers = seeded_client
    multipart = {
        **headers, "Content-Type": "multipart/form-data; boundary=evtest",
        "Transfer-Encoding": "chunked",
    }

    def oversized():
        yield b'--evtest\r\nContent-Disposition: form-data; name="file"; filename="large.txt"\r\n\r\n'
        for _ in range(17):
            yield b"x" * 65_536
        yield b"\r\n--evtest--\r\n"

    large = client.post("/api/v1/sources/upload", content=oversized(), headers=multipart)
    assert large.status_code == 413, large.text
    assert large.json()["code"] == "request_size"
    pdf = PdfWriter()
    pdf.add_blank_page(width=200, height=200)
    buffer = BytesIO()
    pdf.write(buffer)
    result = client.post("/api/v1/sources/upload", files={"file": ("scan.pdf", buffer.getvalue())}, headers=headers)
    assert result.status_code == 422
    assert result.json()["code"] == "ocr_required"
    assert not any(source["hasOriginal"] for source in client.get("/api/v1/sources").json())


def test_concurrent_publication_and_storage_recovery(seeded_client, tmp_path):
    from concurrent.futures import ThreadPoolExecutor
    from sqlalchemy import func, select
    from app.models import EvidenceArtifact
    from app.services.evidence_storage import LocalEvidenceStorage, StorageError

    _, session_factory, _ = seeded_client
    settings = Settings(_env_file=None, evidence_directory=tmp_path / "objects")
    storage = evidence_storage(settings)

    def save(name: str, org: str = "org-alpha-test", adapter=storage):
        with session_factory() as db:
            return save_evidence(
                db, storage=adapter, settings=settings, organization_id=org, uploaded_by="Alex",
                filename=name, stream=BytesIO(b"Concurrent evidence"),
            )

    class FailingStorage(LocalEvidenceStorage):
        def publish(self, key, path, digest, size):
            raise StorageError("unavailable")

    with pytest.raises(StorageError):
        save("failed.txt", adapter=FailingStorage(settings.evidence_directory))
    with session_factory() as db:
        assert db.scalar(select(func.count()).select_from(EvidenceArtifact)) == 0
        db.add(Organization(id="org-other", name="Other", slug="other"))
        db.commit()

    with ThreadPoolExecutor(max_workers=2) as workers:
        first, second = list(workers.map(save, ["first.txt", "second.txt"]))
    assert first[0] == second[0]
    assert sorted([first[1], second[1]]) == [False, True]
    other = save("first.txt", org="org-other")
    assert other[1] and other[0] != first[0]
    with session_factory() as db:
        assert db.scalar(select(func.count()).select_from(EvidenceArtifact)) == 2



def test_retry_after_database_commit_failure_reuses_private_object(seeded_client, monkeypatch, tmp_path):
    from sqlalchemy.exc import OperationalError
    from app.models import EvidenceArtifact

    _, session_factory, _ = seeded_client
    settings = Settings(_env_file=None, evidence_directory=tmp_path / "recovery")
    storage = evidence_storage(settings)
    data = b"Recoverable evidence"

    def save(db):
        return save_evidence(
            db, storage=storage, settings=settings, organization_id="org-alpha-test",
            uploaded_by="Alex", filename="recover.txt", stream=BytesIO(data),
        )

    def fail_commit():
        raise OperationalError(None, None, RuntimeError("disconnected"))

    with session_factory() as db:
        monkeypatch.setattr(db, "commit", fail_commit)
        with pytest.raises(OperationalError):
            save(db)
    [orphan] = list(storage.objects())
    with session_factory() as db:
        source_id, created = save(db)
        assert created
        assert db.get(EvidenceArtifact, source_id).storage_key == orphan.key
    with storage.open(orphan.key) as stream:
        assert stream.read() == data


def test_legacy_original_migration_keeps_citation_bytes(seeded_client, monkeypatch, tmp_path):
    from app import evidence_maintenance
    from app.models import EvidenceArtifact, ExtractionRevision, Source, SourceChunk
    from app.models.source import SourceOriginal

    client, session_factory, headers = seeded_client
    content = b"Legacy pressure readings"
    digest = sha256(content).hexdigest()
    with session_factory.begin() as db:
        db.add(Source(
            id="legacy-pressure", organization_id="org-alpha-test", name="Legacy readings",
            original_filename="pressure.txt", status="completed", file_type="TXT", mime_type="text/plain",
            metadata_={"hasOriginal": True}, checksum_sha256=digest,
        ))
        db.flush()
        db.add(SourceOriginal(source_id="legacy-pressure", content=content))
        revision = ExtractionRevision(source_id="legacy-pressure", pipeline_version="legacy")
        db.add(revision)
        db.flush()
        chunk = SourceChunk(source_id="legacy-pressure", revision_id=revision.id, chunk_index=0, content=content.decode())
        db.add(chunk)
        db.flush()
        chunk_id = chunk.id

    settings = Settings(_env_file=None, evidence_directory=tmp_path / "originals")
    monkeypatch.setattr(evidence_maintenance, "get_settings", lambda: settings)
    monkeypatch.setattr(evidence_maintenance, "get_session_factory", lambda: session_factory)
    path = "/api/v1/sources/legacy-pressure"
    assert client.get(path + "/original").content == content
    assert evidence_maintenance.migrate_originals() == 1
    assert evidence_maintenance.migrate_originals(drop_verified_copies=True) == 1
    assert evidence_maintenance.migrate_originals() == 0
    assert client.get(path + "/original").content == content
    assert client.get(path).json()["chunks"][0]["id"] == chunk_id
    with session_factory() as db:
        assert db.get(SourceOriginal, "legacy-pressure") is None
        assert db.get(EvidenceArtifact, "legacy-pressure").sha256 == digest


def test_library_cursor_and_literal_filter(seeded_client):
    from app.models import Source

    client, session_factory, _ = seeded_client
    with session_factory.begin() as db:
        db.add_all(Source(
            id=f"cursor-{idx:02}", organization_id="org-alpha-test", name=f"Report 100% {idx}",
            file_type="TXT",
        ) for idx in range(31))

    params = {"q": "100%"}
    first = client.get("/api/v1/sources/library", params=params).json()
    assert len(first["sources"]) == 30 and first["nextCursor"]
    second = client.get("/api/v1/sources/library", params={**params, "cursor": first["nextCursor"]}).json()
    assert len(second["sources"]) == 1 and second["nextCursor"] is None
    assert second["sources"][0]["id"] not in {source["id"] for source in first["sources"]}


def test_decision_review_from_incident_preserves_history_and_citations(seeded_client) -> None:
    client, _, headers = seeded_client
    root = "/api/v1/workspaces/org-alpha-test"
    note = client.post("/api/v1/sources/note", headers=headers, json={
        "organizationId": "org-alpha-test", "title": "Pump inspection",
        "text": "The original inspection interval on pump 007-A was 30 days. The seal failed after 18 days.",
    })
    assert note.status_code == 201, note.text
    source = note.json()["id"]
    search = client.post(root + "/memory/matches", headers=headers, json={"question": "interval"})
    assert search.status_code == 200, search.text
    passage = search.json()["passages"][0]["sourceChunkId"]
    identifier = {"kind": "asset", "value": "007-A"}
    incident = client.post(root + "/incidents", headers=headers, json={
        "title": "Seal failure", "description": "Seal failed on line two.",
        "occurredAt": "2026-09-01T09:00:00+08:00", "identifiers": [identifier], "passageIds": [passage],
    })
    assert incident.status_code == 201, incident.text
    incident_id = incident.json()["id"]

    draft = client.post(root + "/decisions", headers=headers, json={"title": "Inspection interval"})
    assert draft.status_code == 201, draft.text
    decision = root + "/decisions/" + draft.json()["id"]
    review = decision + "/reviews/" + draft.json()["openReview"]["id"]
    fields = {
        "title": "Inspection interval", "rationale": "Historical inspection data",
        "assumptions": "Stable operating hours", "scope": "Line two",
        "authority": "Operations lead", "effectiveDate": "2026-09-01",
        "reviewCondition": "A failure before inspection", "identifiers": [identifier],
    }
    body = {"fields": fields, "revision": 1, "passageIds": [passage]}
    saved = client.put(review, headers=headers, json=body)
    assert saved.status_code == 200, saved.text
    assert client.put(review, headers=headers, json=body).status_code == 409
    invalid = client.post(review + "/outcome", headers=headers, json={
        **body, "revision": 2, "outcome": "approve", "reason": "Initial record", "fields": {**fields, "scope": ""},
    })
    assert invalid.status_code == 400, invalid.text
    intact = client.get(decision).json()["openReview"]
    assert intact["revision"] == 2 and intact["evidence"][0]["sourceChunkId"] == passage

    submitted = client.post(review + "/outcome", headers=headers, json={
        **body, "revision": 2, "outcome": "approve", "reason": "Approved for line two",
    })
    assert submitted.status_code == 200, submitted.text
    matched = client.post(root + "/memory/matches", headers=headers, json={"incidentId": incident_id})
    assert matched.status_code == 200, matched.text
    assert matched.json()["decisions"][0]["reason"] == "identifier"
    assert passage in [item["sourceChunkId"] for item in matched.json()["passages"]]

    opened = client.post(decision + "/reviews", headers=headers, json={"incidentId": incident_id})
    assert opened.status_code == 201, opened.text
    assert client.post(decision + "/reviews", headers=headers, json={}).status_code == 409
    second = decision + "/reviews/" + opened.json()["id"] + "/outcome"
    payload = {**body, "fields": {**fields, "title": "Shorter inspection interval"},
               "outcome": "revise", "reason": "The seal failed before the first inspection"}
    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(lambda _: client.post(second, headers=headers, json=payload), range(2)))
    assert sorted(result.status_code for result in outcomes) == [200, 409], [result.text for result in outcomes]

    archived = client.delete(f"/api/v1/sources/{source}?organizationId=org-alpha-test", headers=headers)
    assert archived.status_code == 200, archived.text
    detail = client.get(decision).json()
    assert detail["activeVersion"] == 2 and len(detail["history"]) == 2
    assert [version["fields"]["title"] for version in detail["versions"]] == [
        "Shorter inspection interval", "Inspection interval",
    ]
    assert all(version["evidence"][0]["sourceChunkId"] == passage for version in detail["versions"])
    assert client.get(f"/api/v1/sources/{source}/passages/{passage}?organizationId=org-alpha-test").status_code == 200
    assert client.get(root + "/incidents/" + incident_id).json()["decisions"][0]["id"] == detail["id"]

    for outcome in ("defer", "reaffirm"):
        opened = client.post(decision + "/reviews", headers=headers, json={})
        assert opened.status_code == 201, opened.text
        assert opened.json()["evidence"][0]["sourceChunkId"] == passage
        finished = client.post(decision + "/reviews/" + opened.json()["id"] + "/outcome", headers=headers, json={
            **payload, "outcome": outcome, "reason": "Review recorded",
        })
        assert finished.status_code == 200, finished.text
        assert client.get(decision).json()["activeVersion"] == 2

    json_export = client.get(decision + "/audit-packet", params={"format": "json"})
    assert json_export.status_code == 200, json_export.text
    assert json_export.headers["cache-control"] == "no-store"
    assert "shorter-inspection-interval-audit-packet.json" in json_export.headers["content-disposition"]
    packet = json_export.json()
    assert packet["decision"]["activeVersion"] == 2
    assert packet["activeVersion"]["number"] == 2
    assert packet["activeVersion"]["isActive"] is True
    assert [(v["number"], v["isActive"]) for v in packet["versions"]] == [(2, True), (1, False)]
    assert len(packet["timeline"]) == 4
    assert [item["outcome"] for item in packet["timeline"]] == ["approve", "revise", "defer", "reaffirm"]
    assert packet["timeline"][1]["incident"]["id"] == incident_id
    assert packet["activeVersion"]["evidence"][0]["sourceChunkId"] == passage

    md_export = client.get(decision + "/audit-packet", params={"format": "markdown"})
    assert md_export.status_code == 200, md_export.text
    assert md_export.headers["content-type"].startswith("text/markdown")
    assert "shorter-inspection-interval-audit-packet.md" in md_export.headers["content-disposition"]
    assert "### Version 2 [ACTIVE]" in md_export.text
    assert "### Version 1 [HISTORICAL]" in md_export.text
    assert "The seal failed before the first inspection" in md_export.text


def test_decision_workspace_and_editor_roles(seeded_client) -> None:
    client, sessions, headers = seeded_client
    root = "/api/v1/workspaces/org-alpha-test"
    decision = client.post(root + "/decisions", headers=headers, json={"title": "Draft decision"})
    assert decision.status_code == 201, decision.text
    with sessions.begin() as db:
        db.add(Organization(id="other", slug="other", name="Other", metadata_={}))
        db.add(User(id="role-test", email="viewer@example.test", full_name="Test User",
                    password_hash=hash_password("correct-horse-battery-staple"), is_active=True))
        db.flush()
        db.add_all([
            OrganizationMembership(id="member-other", organization_id="other", user_id="role-test", role="member"),
            OrganizationMembership(id="viewer-alpha", organization_id="org-alpha-test", user_id="role-test", role="viewer"),
        ])

    signed_in = client.post("/api/v1/auth/login", json={
        "email": "viewer@example.test", "password": "correct-horse-battery-staple",
    }, headers={"Origin": TEST_ORIGIN})
    assert signed_in.status_code == 200, signed_in.text
    headers = {"Origin": TEST_ORIGIN, "X-CSRF-Token": signed_in.json()["csrfToken"]}
    decision_id = decision.json()["id"]
    assert client.get(root + "/decisions/" + decision_id).status_code == 200
    assert client.get(root + "/decisions/" + decision_id + "/audit-packet").status_code == 200
    assert client.post(root + "/decisions", headers=headers, json={"title": "Forbidden"}).status_code == 403
    other = "/api/v1/workspaces/other"
    assert client.get(other + "/decisions/" + decision_id).status_code == 404
    assert client.get(other + "/decisions/" + decision_id + "/audit-packet").status_code == 404
    match = client.post(other + "/memory/matches", headers=headers, json={"decisionId": decision_id})
    assert match.status_code == 404
    assert client.post(other + "/decisions", headers=headers, json={"title": "Allowed"}).status_code == 201


def test_local_retrieval_backfill_uses_current_scoped_windows(seeded_client, monkeypatch) -> None:
    from app import retrieval_index
    from app.services import local_retrieval

    class Embedded:
        def passage_embed(self, texts, **kwargs):
            return ([1.0] + [0.0] * 383 for _ in texts)

        def query_embed(self, question):
            return iter([[1.0] + [0.0] * 383])

    monkeypatch.setattr(retrieval_index, "embedding_model", lambda cache: Embedded())
    monkeypatch.setattr(local_retrieval, "embedding_model", lambda cache: Embedded())
    monkeypatch.setattr(retrieval_index, "passage_windows",
                        lambda cache, content: [(0, len(content) // 2), (len(content) // 2, len(content))])
    client, sessions, headers = seeded_client
    original = client.app.dependency_overrides[get_settings]()
    settings = original.model_copy(update={"retrieval_profile": "hybrid"})
    client.app.dependency_overrides[get_settings] = lambda: settings
    notes = []
    for title, body in (("Included", "Technicians isolate the cable."), ("Excluded", "Unrelated report.")):
        note = client.post("/api/v1/sources/note", headers=headers, json={"title": title, "text": body})
        assert note.status_code == 201, note.text
        notes.append(note.json()["id"])
    included, _excluded = notes
    payload = {"question": "unplug", "sourceIds": [included]}
    url = "/api/v1/workspaces/org-alpha-test/memory/matches"
    waiting = client.post(url, headers=headers, json=payload)
    assert waiting.status_code == 200, waiting.text
    assert waiting.json()["retrieval"] == "indexing" and waiting.json()["passages"] == []
    with sessions() as db:
        assert retrieval_index.index_batch(db, settings, "org-alpha-test") > 0
    with sessions() as db:
        assert retrieval_index.index_batch(db, settings, "org-alpha-test") == 0
        joined = db.execute(text(
            "SELECT count(*) FROM passage_embeddings pe JOIN source_chunks p ON pe.passage_id = p.id "
            "WHERE p.source_id = :source"
        ), {"source": included})
        assert joined.scalar_one() == 2
    found = client.post(url, headers=headers, json=payload)
    assert found.status_code == 200, found.text
    assert found.json()["retrieval"] == "hybrid"
    assert [row["sourceId"] for row in found.json()["passages"]] == [included]
    forbidden = client.post("/api/v1/workspaces/unknown/memory/matches", headers=headers, json=payload)
    assert forbidden.status_code == 403

    def missing_model(cache):
        raise FileNotFoundError("cache unavailable")

    monkeypatch.setattr(local_retrieval, "embedding_model", missing_model)
    fallback = client.post(url, headers=headers, json={**payload, "question": "cable"})
    assert fallback.json()["retrieval"] == "keyword" and fallback.json()["passages"][0]["sourceId"] == included
    client.delete(f"/api/v1/sources/{included}", headers=headers)
    monkeypatch.setattr(local_retrieval, "embedding_model", lambda cache: Embedded())
    archived = client.post(url, headers=headers, json=payload)
    assert archived.status_code == 200 and archived.json()["passages"] == []


def test_gemini_requires_workspace_consent_and_one_exact_preview(seeded_client, monkeypatch) -> None:
    from app.schemas.review_assistance import GeminiAnswer
    from app.services import review_assistance
    from app.services.gemini_comparison import ComparisonError, verify_answer
    from pydantic import SecretStr
    from json import loads

    client, _, headers = seeded_client
    settings = client.app.dependency_overrides[get_settings]().model_copy(
        update={"gemini_api_key": SecretStr("synthetic-provider-test-key")}
    )
    client.app.dependency_overrides[get_settings] = lambda: settings
    root = "/api/v1/workspaces/org-alpha-test"
    provider = root + "/review-provider"
    assert client.get(provider).json() == {"provider": "google", "configured": True, "enabled": False, "approvedAt": None}
    assert client.put(provider, headers=headers, json={"enabled": True}).status_code == 400
    draft = client.post(root + "/decisions", headers=headers, json={"title": "Seal replacement"}).json()
    detail = root + "/decisions/" + draft["id"]
    fields = {
        "title": "Seal replacement", "rationale": "Reuse seals that pass inspection",
        "assumptions": "Stable stock", "scope": "Line two", "authority": "Lead",
        "reviewCondition": "Failed inspections", "effectiveDate": "2026-09-01",
    }
    assert client.post(detail + "/reviews/" + draft["openReview"]["id"] + "/outcome", headers=headers, json={
        "revision": 1, "fields": fields, "outcome": "approve", "reason": "Initial decision",
    }).status_code == 200
    review = client.post(detail + "/reviews", headers=headers, json={}).json()
    base = detail + "/reviews/" + review["id"] + "/assistance"
    note = client.post("/api/v1/sources/note", headers=headers, json={
        "title": "Inspection note", "text": "The seal failed inspection after 18 days.",
    }).json()
    passage = client.get(f"/api/v1/sources/{note['id']}").json()["chunks"][0]["id"]
    selection = {"passageIds": [passage]}
    assert client.post(base + "/preview", headers=headers, json=selection).status_code == 403
    assert client.put(provider, headers=headers, json={"enabled": True, "termsConfirmed": True}).status_code == 200

    calls = []
    def compare(_settings, preview, payload):
        calls.append(loads(payload))
        return verify_answer(GeminiAnswer.model_validate({
            "status": "comparison", "gaps": ["Was a second seal inspected?"],
            "findings": [{
                "kind": "challenges", "statement": "A seal failed inspection.",
                "citations": [{"label": "P1", "quote": "The seal failed inspection after 18 days."}],
            }],
        }), preview)
    monkeypatch.setattr(review_assistance, "call_gemini", compare)
    prepared = client.post(base + "/preview", headers=headers, json=selection)
    assert prepared.status_code == 200, prepared.text
    assert not calls
    data = prepared.json()
    assert data["context"]["rationale"] == fields["rationale"]
    assert data["passages"][0]["excerpt"] == "The seal failed inspection after 18 days."
    request = {"requestId": data["requestId"]}
    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(lambda _: client.post(base + "/generate", headers=headers, json=request), range(2)))
    assert sorted(response.status_code for response in outcomes) == [200, 409], [response.text for response in outcomes]
    assert len(calls) == 1
    assert calls[0]["passages"] == [{"label": "P1", "excerpt": data["passages"][0]["excerpt"]}]
    result = next(response for response in outcomes if response.status_code == 200)
    assert result.json()["findings"][0]["citations"][0]["reference"]["sourceChunkId"] == passage
    assert result.headers["cache-control"] == "no-store"

    def timeout(*_args):
        raise ComparisonError(504, "Gemini timed out. Continue with manual review.")

    monkeypatch.setattr(review_assistance, "call_gemini", timeout)
    prepared = client.post(base + "/preview", headers=headers, json=selection).json()
    response = client.post(base + "/generate", headers=headers, json={"requestId": prepared["requestId"]})
    assert response.status_code == 504
    assert client.get(detail).json()["openReview"]["id"] == review["id"]

    stale = client.post(base + "/preview", headers=headers, json=selection).json()["requestId"]
    client.delete(f"/api/v1/sources/{note['id']}", headers=headers)
    assert client.post(base + "/generate", headers=headers, json={"requestId": stale}).status_code == 409
    assert client.post(detail + "/reviews/" + review["id"] + "/outcome", headers=headers, json={
        "revision": 1, "fields": fields, "outcome": "defer", "reason": "Manual review after failed request",
    }).status_code == 200


def test_gemini_rejects_unprovided_labels_and_nonverbatim_quotes() -> None:
    from datetime import timedelta
    from app.models.base import utc_now
    from app.schemas.memory import EvidenceReferenceSchema
    from app.schemas.review_assistance import GeminiAnswer, Preview, ComparisonContext, PreviewPassage
    from app.services.gemini_comparison import ComparisonError, verify_answer

    preview = Preview(
        request_id="test", model="mock", expires_at=utc_now() + timedelta(minutes=10),
        context=ComparisonContext(title="Test", rationale="Test", assumptions="Test", scope="Test"),
        passages=[PreviewPassage(
            label="P1", excerpt="The seal failed.",
            reference=EvidenceReferenceSchema(id="p", organization_id="a", source_id="s",
                                               document_code="DOC", document_title="Evidence", excerpt="The seal failed.",
                                               captured_at="2026-09-01", source_chunk_id=1, revision_id=1),
        )],
    )
    for label, quote in (("P2", "The seal failed."), ("P1", "The seal held.")):
        answer = GeminiAnswer.model_validate({
            "status": "comparison", "gaps": [],
            "findings": [{"kind": "supports", "statement": "Test", "citations": [{"label": label, "quote": quote}]}],
        })
        with pytest.raises(ComparisonError, match="could not be verified"):
            verify_answer(answer, preview)


def _publish_schedule(client, headers, root, passage_ids=()):
    draft = client.post(root + "/decisions", headers=headers, json={"title": "Publishing schedule"})
    assert draft.status_code == 201, draft.text
    decision = root + "/decisions/" + draft.json()["id"]
    review = decision + "/reviews/" + draft.json()["openReview"]["id"]
    fields = {
        "title": "Publishing schedule", "rationale": "Audience analytics favored 7:30 PM.",
        "assumptions": "Engagement follows the evening commute", "scope": "Major posts",
        "authority": "Marketing lead", "effectiveDate": "2023-01-01", "reviewCondition": "Audience shift",
        "owner": "Alex Taylor", "department": "Marketing", "reviewDate": "2024-06-01",
        "expectedOutcome": "More engagement", "identifiers": [{"kind": "asset", "value": "SOCIAL-07"}],
    }
    saved = client.put(review, headers=headers, json={"revision": 1, "fields": fields, "passageIds": list(passage_ids)})
    assert saved.status_code == 200, saved.text
    # Simulate a client that predates the optional metadata.
    old_fields = {name: value for name, value in fields.items()
                  if name not in {"owner", "department", "reviewDate", "expectedOutcome"}}
    approved = client.post(review + "/outcome", headers=headers, json={
        "revision": 2, "fields": old_fields, "passageIds": list(passage_ids), "outcome": "approve",
        "reason": "Initial approval",
    })
    assert approved.status_code == 200, approved.text
    return decision, fields


def test_decision_explorer_filters_and_terminal_archive_history(seeded_client):
    client, _, headers = seeded_client
    root = "/api/v1/workspaces/org-alpha-test"
    decision, fields = _publish_schedule(client, headers, root)
    query = {
        "review": "due", "owner": "alex taylor", "department": "Marketing", "asset": "social-07",
        "missingEvidence": "true", "effectiveFrom": "2022-12-31", "effectiveTo": "2023-01-01",
    }
    matches = client.get(root + "/decisions", params=query)
    assert matches.status_code == 200, matches.text
    first = matches.json()[0]
    assert first["status"] == "active" and first["reviewDue"] and first["missingEvidence"]
    assert client.get(root + "/decisions", params={**query, "owner": "Different"}).json() == []
    assert client.get(root + "/decisions", params={**query, "effectiveTo": "2022-01-01"}).status_code == 422
    assert client.patch(decision + "/archive", headers=headers, json={"archived": True}).status_code == 409

    opened = client.post(decision + "/reviews", headers=headers, json={}).json()
    review = decision + "/reviews/" + opened["id"] + "/outcome"
    expired = client.post(review, headers=headers, json={
        "revision": 1, "fields": fields, "outcome": "expire", "reason": "Policy ended",
    })
    assert expired.status_code == 200, expired.text
    assert client.post(decision + "/reviews", headers=headers, json={}).status_code == 409
    archived = client.patch(decision + "/archive", headers=headers, json={"archived": True})
    assert archived.status_code == 200, archived.text
    detail = archived.json()
    assert detail["status"] == "expired" and detail["history"][0]["reason"] == "Policy ended"
    assert detail["versions"][0]["fields"]["expectedOutcome"] == "More engagement"

    exported = client.get(decision + "/audit-packet", params={"format": "json"})
    assert exported.status_code == 200, exported.text
    packet = exported.json()
    assert packet["decision"]["status"] == "expired" and packet["decision"]["archivedAt"]
    assert packet["timeline"][-1]["outcome"] == "expire"
    assert packet["activeVersion"]["fields"]["expectedOutcome"] == "More engagement"
    markdown = client.get(decision + "/audit-packet")
    assert markdown.status_code == 200, markdown.text
    assert "**Current status:** Expired · Archived" in markdown.text
    assert client.get(root + "/decisions").json() == []
    assert client.get(root + "/decisions", params={"archived": "true"}).json()[0]["id"] == detail["id"]
    assert client.post(root + "/memory/matches", headers=headers, json={"question": "publishing"}).json()["decisions"] == []
    for _ in range(2):
        restored = client.patch(decision + "/archive", headers=headers, json={"archived": False})
        assert restored.status_code == 200, restored.text
    assert [(event["archived"], event["actorName"]) for event in restored.json()["archiveHistory"]] == [
        (False, "Alex Taylor"), (True, "Alex Taylor"),
    ]
    assert restored.json()["status"] == "expired"


def test_ask_memory_scopes_and_grounded_single_use_answers(seeded_client, monkeypatch):
    from json import loads

    from app.schemas.ask_memory import ModelAnswer
    from app.services import ask_memory

    client, sessions, headers = seeded_client
    root = "/api/v1/workspaces/org-alpha-test"
    ask = root + "/memory/ask"
    settings = client.app.dependency_overrides[get_settings]()
    from pydantic import SecretStr
    settings.gemini_api_key = SecretStr("integration-stub-key")

    note = client.post("/api/v1/sources/note", headers=headers, json={
        "organizationId": "org-alpha-test", "title": "Campaign analytics",
        "text": "Audience analytics now favor the 9 PM publishing window.",
    })
    assert note.status_code == 201, note.text
    search = {"question": "Why did audience analytics change the publishing schedule?"}
    passages = client.post(ask + "/search", headers=headers, json=search).json()["documents"]
    first = passages[0]["location"]
    decision, fields = _publish_schedule(client, headers, root, [first["passageId"]])
    incident = client.post(root + "/incidents", headers=headers, json={
        "title": "Publishing change", "description": "Audience analytics showed a persistent engagement shift.",
        "occurredAt": "2026-01-01T10:00:00Z",
    })
    assert incident.status_code == 201, incident.text
    response = client.post(ask + "/search", headers=headers, json=search)
    assert response.status_code == 200 and response.headers["Cache-Control"] == "no-store", response.text
    matches = response.json()
    version = matches["decisions"][0]["location"]
    log = matches["incidents"][0]["location"]
    assert version["decisionId"] == decision.rsplit("/", 1)[-1] and version["number"] == 1
    limited = client.post(ask + "/search", headers=headers, json={
        **search, "kinds": ["documents"], "sourceIds": [note.json()["id"]],
    }).json()
    assert limited["documents"] and limited["decisions"] == limited["incidents"] == []
    owner_match = client.post(ask + "/search", headers=headers, json={
        "question": "Alex Taylor", "kinds": ["decisions"],
    }).json()
    assert owner_match["decisions"][0]["location"]["field"] == "owner"
    no_evidence = client.post(ask + "/search", headers=headers, json={"question": "Where is zirconium?"}).json()
    assert all(no_evidence[kind] == [] for kind in ("documents", "decisions", "incidents"))
    empty = client.post(ask + "/search", headers=headers, json={**search, "kinds": []})
    assert empty.status_code == 422

    keys = [
        {"kind": "passage", "passageId": first["passageId"]},
        {"kind": "decision", "versionId": version["versionId"], "field": version["field"]},
        {"kind": "incident", "incidentId": log["incidentId"], "field": log["field"]},
    ]
    body = {**search, "evidence": keys}
    assert client.post(ask + "/preview", headers=headers, json=body).status_code == 403
    assert client.put(ask + "/provider", headers=headers, json={"enabled": True}).status_code == 400
    approved = client.put(ask + "/provider", headers=headers, json={"enabled": True, "termsConfirmed": True})
    assert approved.status_code == 200, approved.text
    assert not client.get(root + "/review-provider").json()["enabled"]

    calls = []
    invalid_quote = False

    def fake_answer(settings, model, payload, instructions, schema):
        calls.append(loads(payload))
        return ModelAnswer.model_validate({
            "status": "answer", "gaps": [], "claims": [{
                "statement": "Current analytics point to 9 PM.",
                "citations": [{"label": "P1", "quote": "invented quote" if invalid_quote else "9 PM"},
                              {"label": "P2", "quote": calls[-1]["evidence"][1]["excerpt"]}],
            }],
        })

    monkeypatch.setattr(ask_memory, "generate_structured", fake_answer)

    def make_preview():
        result = client.post(ask + "/preview", headers=headers, json=body)
        assert result.status_code == 200, result.text
        assert len(result.json()["evidence"]) == 3
        return {**search, "requestId": result.json()["requestId"]}

    request = make_preview()
    edited = client.post(ask + "/generate", headers=headers, json={**request, "question": "Altered question"})
    assert edited.status_code == 409 and not calls, edited.text
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: client.post(ask + "/generate", headers=headers, json=request), range(2)))
    assert sorted(result.status_code for result in results) == [200, 409], [result.text for result in results]
    answer = next(result.json() for result in results if result.status_code == 200)
    assert len(calls) == 1 and calls[0]["question"] == search["question"]
    assert answer["claims"][0]["citations"][1]["location"]["versionId"] == version["versionId"]
    assert "note" not in calls[0]["evidence"][0] and "sourceId" not in calls[0]["evidence"][0]

    invalid_quote = True
    invalid = client.post(ask + "/generate", headers=headers, json=make_preview())
    assert invalid.status_code == 502, invalid.text
    request = make_preview()
    opened = client.post(decision + "/reviews", headers=headers, json={}).json()
    revised = client.post(decision + "/reviews/" + opened["id"] + "/outcome", headers=headers, json={
        "revision": 1, "fields": {**fields, "rationale": "Audience analytics now favor 9 PM."},
        "passageIds": [first["passageId"]], "outcome": "revise", "reason": "New analytics",
    })
    assert revised.status_code == 200, revised.text
    assert client.post(ask + "/generate", headers=headers, json=request).status_code == 409
    historical = client.get(decision).json()["versions"][1]
    assert historical["id"] == version["versionId"]
    assert historical["fields"]["rationale"] == "Audience analytics favored 7:30 PM."

    with sessions.begin() as db:
        # A foreign incident ID must not resolve, even if its author knows the ID.
        db.add(Organization(id="other-ask", slug="other-ask", name="Other"))
        db.flush()
        from app.models import Incident
        db.add(Incident(id="foreign-incident", organization_id="other-ask", title="Foreign",
                        description="Audience analytics", occurred_at=datetime.now(timezone.utc),
                        identifiers=[], identifier_keys=[]))
    foreign = client.post(ask + "/preview", headers=headers, json={
        **search, "evidence": [{"kind": "incident", "incidentId": "foreign-incident", "field": "description"}],
    })
    assert foreign.status_code == 409 and "Foreign" not in foreign.text


def test_ask_discards_result_if_workspace_revokes_consent_during_generation(seeded_client, monkeypatch):
    from pydantic import SecretStr

    from app.schemas.ask_memory import ModelAnswer
    from app.services import ask_memory

    client, sessions, headers = seeded_client
    root = "/api/v1/workspaces/org-alpha-test/memory/ask"
    client.app.dependency_overrides[get_settings]().gemini_api_key = SecretStr("integration-stub-key")
    incident = client.post("/api/v1/workspaces/org-alpha-test/incidents", headers=headers, json={
        "title": "Trial log", "description": "The trial began at noon.",
        "occurredAt": "2026-01-01T10:00:00Z",
    }).json()
    assert client.put(root + "/provider", headers=headers, json={
        "enabled": True, "termsConfirmed": True,
    }).status_code == 200
    question = "When did the trial start?"
    preview = client.post(root + "/preview", headers=headers, json={
        "question": question,
        "evidence": [{"kind": "incident", "incidentId": incident["id"], "field": "description"}],
    })
    assert preview.status_code == 200, preview.text

    def revoke_and_answer(*args):
        # This commit would block if the dispatch still held the organization lock.
        with sessions.begin() as db:
            db.execute(text("SET LOCAL lock_timeout = '1000ms'"))
            workspace = db.get(Organization, "org-alpha-test")
            workspace.ask_approved_at = None
            workspace.ask_approved_by = None
        return ModelAnswer.model_validate({
            "status": "answer", "claims": [{
                "statement": "The trial began at noon.", "citations": [{"label": "P1", "quote": "noon"}],
            }], "gaps": [],
        })

    monkeypatch.setattr(ask_memory, "generate_structured", revoke_and_answer)
    sent = client.post(root + "/generate", headers=headers, json={
        "requestId": preview.json()["requestId"], "question": question,
    })
    assert sent.status_code == 403 and sent.headers["Cache-Control"] == "no-store", sent.text
    assert "noon" not in sent.text


def test_document_analysis_persists_verified_drafts_and_correlates_trace(seeded_client, monkeypatch):
    from pydantic import SecretStr

    from app.services import document_analysis

    client, sessions, headers = seeded_client
    settings = client.app.dependency_overrides[get_settings]()
    settings.llm_provider = "openrouter"
    settings.openrouter_api_key = SecretStr("test-key-must-not-be-logged")
    quote = "The calibration valve held 12 bar."
    with sessions() as db:
        source_id, _ = save_evidence(
            db, storage=evidence_storage(settings), settings=settings, organization_id="org-alpha-test",
            uploaded_by="Alex Taylor", filename="test-calibration.txt", department=None,
            stream=BytesIO(quote.encode()),
        )
    url = f"/api/v1/sources/{source_id}/analysis"
    params = {"organizationId": "org-alpha-test"}
    assert client.get(url, params=params).json() is None

    def generate(_settings, _model, payload, _instructions, schema):
        assert loads(payload)["passages"] == [{"label": "P1", "excerpt": quote}]
        finding = {
            "title": "Pressure test", "statement": quote, "classification": "documented_fact",
            "citations": [{"label": "P1", "quote": "calibration valve held 12 bar"}],
        }
        return schema.model_validate({
            "summary": quote,
            "findings": [finding, {**finding, "citations": [{"label": "P9", "quote": quote}]}],
        })

    monkeypatch.setattr(document_analysis, "generate_structured", generate)
    response = client.post(url, params=params, headers=headers)
    assert response.status_code == 200 and response.headers["Cache-Control"] == "no-store", response.text
    result = response.json()
    assert result["status"] == "partial" and result["summary"] == quote
    assert result["provider"] == "openrouter" and len(result["findings"]) == 1
    assert result["findings"][0]["citations"][0]["quote"] == "calibration valve held 12 bar"
    assert result == client.get(url, params=params).json()
    log = settings.trace_log_file.read_text()
    request_events = [loads(line) for line in log.splitlines() if response.headers["X-Request-ID"] in line]
    assert {event["event"] for event in request_events} >= {
        "request_started", "document_passages_prepared", "citation_rejected", "document_analysis_stored", "request_finished",
    }
    assert quote not in log and "test-key-must-not-be-logged" not in log


def test_document_analysis_reuses_running_run_and_rejects_an_archived_source(seeded_client, monkeypatch):
    from pydantic import SecretStr

    from app.models.base import utc_now
    from app.services import document_analysis

    client, sessions, headers = seeded_client
    settings = client.app.dependency_overrides[get_settings]()
    settings.gemini_api_key = SecretStr("fake-key")
    with sessions() as db:
        source_id, _ = save_evidence(
            db, storage=evidence_storage(settings), settings=settings, organization_id="org-alpha-test",
            uploaded_by="Alex Taylor", filename="running-calibration.txt", department=None,
            stream=BytesIO(b"The calibration is complete."),
        )
    url = f"/api/v1/sources/{source_id}/analysis"
    params = {"organizationId": "org-alpha-test"}
    dispatched, finish = Event(), Event()

    def generate(_settings, _model, _payload, _instructions, schema):
        dispatched.set()
        assert finish.wait(8)
        return schema(summary="The calibration is complete.", findings=[])

    monkeypatch.setattr(document_analysis, "generate_structured", generate)
    with ThreadPoolExecutor(max_workers=1) as pool:
        first = pool.submit(client.post, url, params=params, headers=headers)
        try:
            assert dispatched.wait(5)
            duplicate = client.post(url, params=params, headers=headers)
            assert duplicate.json()["status"] == "running"
            with sessions.begin() as db:
                db.execute(text("SET LOCAL lock_timeout = '1000ms'"))
                db.get(Source, source_id).archived_at = utc_now()
        finally:
            finish.set()
        result = first.result(timeout=8).json()
    assert result["id"] == duplicate.json()["id"]
    assert result["status"] == "failed" and result["summary"] is None
    assert "document changed" in result["errorMessage"]
