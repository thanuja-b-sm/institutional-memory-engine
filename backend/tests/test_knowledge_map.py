"""PostgreSQL and mocked-OpenRouter integration tests for Knowledge Map & Institutional Learning."""

from collections.abc import Generator
from email.message import Message
from io import BytesIO
import json
from urllib.error import HTTPError
from urllib.parse import urlparse, urlunparse

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from pydantic import SecretStr
import pytest
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import REPO_ROOT, Settings, get_settings
from app.core.database import get_db
from app.core.security import hash_password
from app.main import create_application
from app.models import (
    DecisionReview,
    DecisionVersion,
    Entity,
    Incident,
    IncidentAnalysis,
    IncidentReassessment,
    KnowledgeEdge,
    KnowledgeReviewEvent,
    Organization,
    OrganizationMembership,
    User,
)
from app.api.v1 import sources as sources_api
from app.services import gemini_comparison

TEST_ORIGIN = "http://127.0.0.1:5173"
TEST_PEPPER = "dedicated-knowledge-map-test-pepper"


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
    assert urlparse(url).path.lstrip("/").endswith("_test")
    return url


@pytest.fixture(scope="module")
def test_db_url() -> str:
    url = _resolve_test_db_url()
    alembic_cfg = Config(str(REPO_ROOT / "backend" / "alembic.ini"))
    alembic_cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(alembic_cfg, "head")
    return url


@pytest.fixture
def tea_client(
    test_db_url: str, tmp_path
) -> Generator[tuple[TestClient, sessionmaker[Session], dict[str, str], Settings], None, None]:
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
    factory = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    with factory() as session:
        with session.begin():
            session.add(
                Organization(
                    id="org-tea-factory",
                    name="Ceylon Highlands Tea Factory",
                    slug="org-tea-factory",
                    metadata_={"isEmpty": False},
                )
            )
            session.add(
                Organization(
                    id="org-other-plant",
                    name="Other Plant",
                    slug="org-other-plant",
                    metadata_={"isEmpty": False},
                )
            )
            session.add(
                User(
                    id="usr-tea-owner",
                    email="qa@ceylontea.test",
                    full_name="Nimali Jayawardena",
                    password_hash=hash_password("tea-factory-secure-pass"),
                    is_active=True,
                )
            )
            session.flush()
            session.add(
                OrganizationMembership(
                    id="mem-tea-owner",
                    user_id="usr-tea-owner",
                    organization_id="org-tea-factory",
                    role="owner",
                )
            )

    test_settings = Settings(
        _env_file=None,
        database_url=test_db_url,
        login_rate_limit_pepper=TEST_PEPPER,
        max_upload_size_mb=1,
        evidence_directory=tmp_path / "originals",
        trace_log_file=tmp_path / "trace.log",
        llm_provider="openrouter",
        openrouter_api_key=SecretStr("synthetic-openrouter-key"),
        openrouter_model="google/gemini-3.8-flash",
    )
    app = create_application(test_settings)

    def override_get_db() -> Generator[Session, None, None]:
        with factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_settings] = lambda: test_settings

    with TestClient(app) as client:
        login_res = client.post(
            "/api/v1/auth/login",
            json={"email": "qa@ceylontea.test", "password": "tea-factory-secure-pass"},
            headers={"Origin": TEST_ORIGIN},
        )
        assert login_res.status_code == 200
        headers = {"Origin": TEST_ORIGIN, "X-CSRF-Token": login_res.json()["csrfToken"]}
        yield client, factory, headers, test_settings

    engine.dispose()


def _create_note(client: TestClient, headers: dict[str, str], org: str, title: str, text_body: str) -> dict:
    res = client.post(
        "/api/v1/sources/note",
        headers=headers,
        json={"organizationId": org, "title": title, "text": text_body},
    )
    assert res.status_code == 201, res.text
    src = res.json()
    detail = client.get(f"/api/v1/sources/{src['id']}", params={"organizationId": org})
    assert detail.status_code == 200, detail.text
    return detail.json()


def _openrouter_ok(payload_obj: dict):
    class FakeResp:
        headers = {"x-openrouter-request-id": "or-req-test"}

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def read(self):
            return json.dumps({
                "model": "google/gemini-3.8-flash",
                "choices": [{"finish_reason": "stop", "message": {"content": json.dumps(payload_obj)}}],
            }).encode()

    return lambda *_args, **_kwargs: FakeResp()


def test_tea_factory_end_to_end_learning_reassessment_and_graph(tea_client, monkeypatch):
    client, sessions, headers, _ = tea_client
    monkeypatch.setattr(sources_api, "generate_analysis", lambda *_args, **_kwargs: None)
    root = "/api/v1/workspaces/org-tea-factory"

    # Year 1: Evidence note, moisture incident, supplier-focused decision
    y1_note = _create_note(
        client,
        headers,
        "org-tea-factory",
        "Year 1 Export Lab Report",
        "Batch BOP-101 recorded moisture level of 8.4% exceeding the 6.5% export limit. "
        "Initial inspection suggested supplier Kandy Leaf Co may have delivered under-fired leaf.",
    )
    y1_chunk_id = y1_note["chunks"][0]["id"]
    inc_y1 = client.post(
        f"{root}/incidents",
        headers=headers,
        json={
            "title": "Year 1: Batch BOP-101 moisture above export limit",
            "description": "Tea batch BOP-101 failed export moisture inspection at 8.4%. Initial signs pointed to supplier processing.",
            "occurredAt": "2024-05-10T09:00:00Z",
            "identifiers": [{"kind": "lot", "value": "BOP-101"}],
            "passageIds": [y1_chunk_id],
        },
    ).json()

    dec_y1 = client.post(
        f"{root}/decisions",
        headers=headers,
        json={"title": "Require supplier pre-shipment moisture certificates", "incidentId": inc_y1["id"]},
    ).json()
    rev = dec_y1["openReview"]
    submit = client.post(
        f"{root}/decisions/{dec_y1['id']}/reviews/{rev['id']}/outcome",
        headers=headers,
        json={
            "revision": rev["revision"],
            "outcome": "approve",
            "reason": "Mitigate supplier moisture risk based on Year 1 lab findings.",
            "passageIds": [y1_chunk_id],
            "fields": {
                **rev["fields"],
                "rationale": "Supplier delivery may have exceeded moisture limits.",
                "assumptions": "Factory storage humidity remained within target range.",
                "scope": "All external supplier lots.",
                "authority": "Quality Assurance Manager",
                "effectiveDate": "2024-05-15",
                "reviewCondition": "Review if moisture failures recur in stored lots.",
                "owner": "Nimali Jayawardena",
                "department": "Quality Assurance",
                "expectedOutcome": "Moisture failures drop below 6.5%.",
            },
        },
    )
    assert submit.status_code == 200, submit.text

    # Year 1 hypothesis edge (manual)
    supplier_cause = client.post(
        f"{root}/knowledge-map/causes",
        headers=headers,
        json={
            "title": "Supplier under-fired tea leaf",
            "description": "Supplier may have delivered improperly processed leaf.",
            "incidentId": inc_y1["id"],
            "department": "Procurement",
            "epistemicCategory": "hypothesis",
            "assessmentStatus": "under_investigation",
            "evidence": [{"evidenceRole": "supports", "sourceChunkId": y1_chunk_id, "quote": "supplier Kandy Leaf Co may have delivered under-fired leaf"}],
        },
    )
    assert supplier_cause.status_code == 201, supplier_cause.text
    supplier_edge_id = supplier_cause.json()["edge"]["id"]

    # Year 2: Warehouse humidity control failure discovered & Incident 1 reassessed WITHOUT rewriting Year 1 decision
    y2_note = _create_note(
        client,
        headers,
        "org-tea-factory",
        "Year 2 Warehouse HVAC Audit",
        "Engineering audit of Warehouse Bay 2 showed dehumidifier damper stuck open since April 2024, "
        "raising relative humidity above 78% during BOP-101 storage.",
    )
    y2_chunk_id = y2_note["chunks"][0]["id"]
    reassess = client.post(
        f"{root}/incidents/{inc_y1['id']}/reassessments",
        headers=headers,
        json={
            "previousExplanation": "Supplier under-fired tea leaf",
            "newExplanation": "Warehouse Bay 2 dehumidifier malfunction during storage",
            "epistemicCategory": "confirmed_explanation",
            "assessmentStatus": "supported",
            "rationale": "Bay 2 humidity control failed starting April 2024, covering BOP-101 storage.",
            "supersedesEdgeId": supplier_edge_id,
            "evidence": [{"evidenceRole": "supports", "sourceChunkId": y2_chunk_id, "quote": "dehumidifier damper stuck open since April 2024"}],
        },
    )
    assert reassess.status_code == 201, reassess.text
    reassessment = reassess.json()
    assert reassessment["approvedByName"] == "Nimali Jayawardena"

    # Original Year 1 decision rationale and version are strictly preserved!
    dec_after = client.get(f"{root}/decisions/{dec_y1['id']}").json()
    assert dec_after["versions"][0]["fields"]["rationale"] == "Supplier delivery may have exceeded moisture limits."

    # Year 3: New moisture incident; AI compares against Year 1, Year 2 reassessment, and contradicting/supporting evidence
    y3_note = _create_note(
        client,
        headers,
        "org-tea-factory",
        "Year 3 Batch BOP-309 Intake Log",
        "Batch BOP-309 moisture measured 7.9% before warehouse placement, while Warehouse Bay 2 humidity sensor read 52% normal. "
        "Dryer chamber #2 exhaust thermometer drifted by -14C during firing.",
    )
    y3_chunk_id = y3_note["chunks"][0]["id"]
    inc_y3 = client.post(
        f"{root}/incidents",
        headers=headers,
        json={
            "title": "Year 3: Batch BOP-309 moisture exceeded specification",
            "description": "Batch BOP-309 measured 7.9% moisture after firing. Need historical comparison before concluding cause.",
            "occurredAt": "2026-06-01T10:00:00Z",
            "identifiers": [{"kind": "lot", "value": "BOP-309"}],
            "passageIds": [y3_chunk_id],
        },
    ).json()

    ai_response = {
        "status": "comparison",
        "incident_summary": "Batch BOP-309 shows high moisture (7.9%) similar in symptom to Year 1 BOP-101, but occurred before warehouse storage while dryer calibration drifted.",
        "similar_incidents": [
            {
                "incident_label": "INC1",
                "similarities": ["Both batches exceeded export moisture limits."],
                "differences": ["Year 3 BOP-309 measured 7.9% before warehouse placement, whereas Year 2 Bay 2 humidity was 78%."],
                "citations": [{"label": "INC1", "quote": "batch BOP-101 failed export moisture inspection at 8.4%."}],
            }
        ],
        "previously_identified_causes": ["Warehouse Bay 2 dehumidifier malfunction during storage", "Supplier under-fired tea leaf"],
        "potential_causes": [
            {
                "title": "Dryer chamber thermometer calibration drift",
                "explanation": "Dryer chamber #2 exhaust thermometer drifted by -14C during firing.",
                "epistemic_category": "hypothesis",
                "previously_identified": False,
                "supporting_citations": [{"label": "P1", "quote": "Dryer chamber #2 exhaust thermometer drifted by -14C during firing."}],
                "contradicting_citations": [],
                "uncertainty_note": "Requires physical recalibration check of Dryer #2.",
            },
            {
                "title": "Warehouse Bay 2 dehumidifier malfunction during storage",
                "explanation": "Previously confirmed in Year 2, though Year 3 logs show Bay 2 normal at 52%.",
                "epistemic_category": "hypothesis",
                "previously_identified": True,
                "supporting_citations": [{"label": "RAS1", "quote": "Warehouse Bay 2 dehumidifier malfunction during storage"}],
                "contradicting_citations": [{"label": "P1", "quote": "Warehouse Bay 2 humidity sensor read 52% normal"}],
                "uncertainty_note": "Contradicted by Year 3 intake timing and Bay 2 sensor reading.",
            },
        ],
        "previous_decisions": [
            {
                "decision_label": "DEC1",
                "decision_title": "Require supplier pre-shipment moisture certificates",
                "corrective_actions": ["Pre-shipment moisture certificates for external supplier lots"],
                "addressed_issue": "partially",
                "assessment": "Addressed external supplier leaf but did not cover internal dryer calibration or warehouse HVAC.",
                "citations": [{"label": "DEC1", "quote": "All external supplier lots."}],
            }
        ],
        "responsible_teams": ["Quality Assurance", "Factory Engineering"],
        "remaining_unknowns": ["Whether Dryer #2 burner airflow was also obstructed."],
        "suggested_questions": ["When was Dryer #2 exhaust thermometer last calibrated?"],
        "proposed_relationships": [
            {
                "source_label": "CURRENT",
                "target_label": "CAUSE:Dryer chamber thermometer calibration drift",
                "relationship_type": "POSSIBLY_CAUSED_BY",
                "epistemic_category": "hypothesis",
                "rationale": "Supported by -14C thermometer drift note.",
                "supporting_citations": [{"label": "P1", "quote": "Dryer chamber #2 exhaust thermometer drifted by -14C during firing."}],
                "contradicting_citations": [],
            },
            {
                "source_label": "CAUSE:Dryer chamber thermometer calibration drift",
                "target_label": "DEPT:Factory Engineering",
                "relationship_type": "OWNED_BY",
                "epistemic_category": "hypothesis",
                "rationale": "Dryer calibration falls under engineering maintenance.",
                "supporting_citations": [{"label": "P1", "quote": "Dryer chamber #2 exhaust thermometer drifted by -14C during firing."}],
                "contradicting_citations": [],
            },
        ],
    }

    call_count = 0

    def fake_open(req, timeout):
        nonlocal call_count
        call_count += 1
        sent = json.loads(json.loads(req.data)["messages"][1]["content"])
        y3_label = next(p["label"] for p in sent["passages"] if "Dryer chamber #2" in p["excerpt"])
        resolved = json.loads(json.dumps(ai_response).replace('"label": "P1"', f'"label": "{y3_label}"'))
        return _openrouter_ok(resolved)(req, timeout)

    monkeypatch.setattr(gemini_comparison, "urlopen", fake_open)

    analyze_res = client.post(f"{root}/incidents/{inc_y3['id']}/analyze", headers=headers, json={"force": False})
    assert analyze_res.status_code == 200, analyze_res.text
    analysis = analyze_res.json()
    assert analysis["status"] == "completed"
    assert len(analysis["analysisData"]["potentialCauses"]) == 2
    assert len(analysis["analysisData"]["similarIncidents"]) == 1
    assert call_count == 1

    # Second call without force reuses cached analysis without consuming OpenRouter credits!
    cached_res = client.post(f"{root}/incidents/{inc_y3['id']}/analyze", headers=headers, json={"force": False})
    assert cached_res.status_code == 200
    assert cached_res.json()["id"] == analysis["id"]
    assert call_count == 1

    # Verify AI proposals are pending_review (never auto-approved or confirmed_explanation)
    knowledge = client.get(f"{root}/incidents/{inc_y3['id']}/knowledge").json()
    ai_edges = [e for e in knowledge["edges"] if e["origin"] == "ai"]
    assert ai_edges
    assert all(e["reviewStatus"] == "pending_review" for e in ai_edges)
    assert all(e["epistemicCategory"] != "confirmed_explanation" for e in ai_edges)

    # Approve a pending edge and verify audit log + graph filtering
    sim_edge = next(e for e in ai_edges if e["relationshipType"] == "INCIDENT_SIMILAR_TO")
    approved = client.post(
        f"{root}/knowledge-map/edges/{sim_edge['id']}/review",
        headers=headers,
        json={"decision": "approve", "note": "Symptoms match Year 1 moisture failure."},
    )
    assert approved.status_code == 200
    assert approved.json()["reviewStatus"] == "approved"

    # Duplicate manual edge creation merges rather than duplicating
    dup = client.post(
        f"{root}/knowledge-map/edges",
        headers=headers,
        json={
            "sourceKind": "incident",
            "sourceId": inc_y3["id"],
            "targetKind": "incident",
            "targetId": inc_y1["id"],
            "relationshipType": "INCIDENT_SIMILAR_TO",
            "epistemicCategory": "hypothesis",
            "rationale": "Confirmed symptom similarity.",
        },
    )
    assert dup.status_code == 201
    assert dup.json()["id"] == sim_edge["id"]

    # Check graph API: no duplicate Entity rows created for Incidents/Decisions/Sources
    with sessions() as db:
        entity_types = set(db.scalars(select(Entity.type).where(Entity.organization_id == "org-tea-factory")))
        assert entity_types.isdisjoint({"incident", "decision", "source", "finding", "passage"})
        audit_count = db.scalars(
            select(KnowledgeReviewEvent).where(KnowledgeReviewEvent.organization_id == "org-tea-factory")
        ).all()
        assert len(audit_count) >= 3

    # Focal expansion + filtering on Knowledge Map graph
    graph = client.get(
        f"{root}/knowledge-map/graph",
        params={"focalKind": "incident", "focalId": inc_y3["id"]},
    ).json()
    assert graph["focalKey"] == f"incident:{inc_y3['id']}"
    node_keys = {n["key"] for n in graph["nodes"]}
    assert f"incident:{inc_y3['id']}" in node_keys
    assert f"incident:{inc_y1['id']}" in node_keys

    # Search and filter by entityTypes, relationshipTypes, and reviewStatuses
    filtered_graph = client.get(
        f"{root}/knowledge-map/graph",
        params={
            "q": "BOP-309",
            "relationshipTypes": "INCIDENT_SIMILAR_TO",
            "reviewStatuses": "approved",
        },
    ).json()
    assert any(e["relationshipType"] == "INCIDENT_SIMILAR_TO" and e["reviewStatus"] == "approved" for e in filtered_graph["edges"])
    assert all(e["relationshipType"] == "INCIDENT_SIMILAR_TO" for e in filtered_graph["edges"])

    entity_filtered = client.get(
        f"{root}/knowledge-map/graph",
        params={"entityTypes": "cause_hypothesis"},
    ).json()
    assert entity_filtered["nodes"]
    assert all(n["kind"] == "cause_hypothesis" for n in entity_filtered["nodes"])

    # Workspace isolation check: cannot query or mutate another workspace
    isolated = client.get(f"/api/v1/workspaces/org-other-plant/knowledge-map/graph")
    assert isolated.status_code == 403


def test_fabricated_citations_rejected_and_insufficient_evidence_handled(tea_client, monkeypatch):
    client, _, headers, _ = tea_client
    root = "/api/v1/workspaces/org-tea-factory"

    inc = client.post(
        f"{root}/incidents",
        headers=headers,
        json={
            "title": "Minor moisture reading without lab report",
            "description": "Single verbal report of dampness in sorting room.",
            "occurredAt": "2026-07-01T08:00:00Z",
            "identifiers": [],
            "passageIds": [],
        },
    ).json()

    fabricated_payload = {
        "status": "insufficient_evidence",
        "incident_summary": "Only a single verbal report exists; insufficient evidence for causal attribution.",
        "similar_incidents": [],
        "previously_identified_causes": [],
        "potential_causes": [
            {
                "title": "Fabricated boiler failure",
                "explanation": "Claims boiler leaked steam.",
                "epistemic_category": "hypothesis",
                "previously_identified": False,
                "supporting_citations": [{"label": "P99", "quote": "Boiler leaked steam everywhere"}],
                "contradicting_citations": [],
                "uncertainty_note": "None",
            }
        ],
        "previous_decisions": [],
        "responsible_teams": [],
        "remaining_unknowns": ["No moisture measurements or equipment logs attached."],
        "suggested_questions": ["Are there hygrometer logs from the sorting room?"],
        "proposed_relationships": [
            {
                "source_label": "CURRENT",
                "target_label": "CAUSE:Fabricated boiler failure",
                "relationship_type": "POSSIBLY_CAUSED_BY",
                "epistemic_category": "hypothesis",
                "rationale": "Fake quote.",
                "supporting_citations": [{"label": "CURRENT", "quote": "non-existent quote in incident"}],
                "contradicting_citations": [],
            }
        ],
    }

    monkeypatch.setattr(gemini_comparison, "urlopen", _openrouter_ok(fabricated_payload))
    res = client.post(f"{root}/incidents/{inc['id']}/analyze", headers=headers, json={"force": True})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["status"] == "partial"
    assert body["analysisData"]["status"] == "insufficient_evidence"
    assert body["analysisData"]["potentialCauses"] == []
    assert body["analysisData"]["proposedEdgeIds"] == []
    assert "omitted" in (body["errorMessage"] or "")


def test_openrouter_error_and_invalid_json_handled_safely(tea_client, monkeypatch):
    client, sessions, headers, _ = tea_client
    root = "/api/v1/workspaces/org-tea-factory"

    inc = client.post(
        f"{root}/incidents",
        headers=headers,
        json={
            "title": "Drying room temperature alert",
            "description": "Sensor alert at 11:00.",
            "occurredAt": "2026-08-01T11:00:00Z",
            "identifiers": [],
            "passageIds": [],
        },
    ).json()

    # 1. Invalid structured JSON from OpenRouter -> failed analysis persisted cleanly
    monkeypatch.setattr(
        gemini_comparison,
        "urlopen",
        _openrouter_ok({"unexpected": "shape"}),
    )
    invalid_res = client.post(f"{root}/incidents/{inc['id']}/analyze", headers=headers, json={"force": True})
    assert invalid_res.status_code == 200
    assert invalid_res.json()["status"] == "failed"
    assert "invalid structured answer" in (invalid_res.json()["errorMessage"] or "").lower()

    # 2. HTTP 429 rate limit -> failed analysis without leaking internal secrets
    def raise_429(req, timeout):
        hdrs = Message()
        raise HTTPError(req.full_url, 429, "Too Many Requests", hdrs, BytesIO(b'{"error":{"message":"secret-upstream"}}'))

    monkeypatch.setattr(gemini_comparison, "urlopen", raise_429)
    monkeypatch.setattr(gemini_comparison.time, "sleep", lambda _d: None)
    err_res = client.post(f"{root}/incidents/{inc['id']}/analyze", headers=headers, json={"force": True})
    assert err_res.status_code == 200
    assert err_res.json()["status"] == "failed"
    assert "secret-upstream" not in (err_res.json()["errorMessage"] or "")
    assert "rate limit" in (err_res.json()["errorMessage"] or "").lower()


def test_previously_rejected_hypothesis_can_be_reopened_with_new_evidence(tea_client, monkeypatch):
    client, _, headers, _ = tea_client
    monkeypatch.setattr(sources_api, "generate_analysis", lambda *_args, **_kwargs: None)
    root = "/api/v1/workspaces/org-tea-factory"

    note1 = _create_note(client, headers, "org-tea-factory", "Initial check", "Drying fan belt tension appeared normal.")
    inc = client.post(
        f"{root}/incidents",
        headers=headers,
        json={
            "title": "Uneven leaf drying",
            "description": "Upper tray dried unevenly.",
            "occurredAt": "2026-09-01T08:00:00Z",
            "identifiers": [],
            "passageIds": [note1["chunks"][0]["id"]],
        },
    ).json()

    cause = client.post(
        f"{root}/knowledge-map/causes",
        headers=headers,
        json={
            "title": "Drying fan belt slip",
            "description": "Suspected belt slip reducing airflow.",
            "incidentId": inc["id"],
            "epistemicCategory": "hypothesis",
            "assessmentStatus": "under_investigation",
        },
    ).json()

    rejected = client.post(
        f"{root}/knowledge-map/causes/{cause['id']}/review",
        headers=headers,
        json={"assessmentStatus": "rejected", "note": "Initial belt check passed."},
    )
    assert rejected.status_code == 200
    assert rejected.json()["assessmentStatus"] == "rejected"

    note2 = _create_note(client, headers, "org-tea-factory", "Strobe test", "Strobe test revealed belt slipping under full leaf load.")
    reopened = client.post(
        f"{root}/knowledge-map/causes/{cause['id']}/review",
        headers=headers,
        json={
            "assessmentStatus": "supported",
            "epistemicCategory": "confirmed_explanation",
            "note": "Confirmed under load by strobe test.",
            "evidence": [{"evidenceRole": "supports", "sourceChunkId": note2["chunks"][0]["id"], "quote": "belt slipping under full leaf load"}],
        },
    )
    assert reopened.status_code == 200
    assert reopened.json()["assessmentStatus"] == "supported"
    assert reopened.json()["epistemicCategory"] == "confirmed_explanation"

    detail = client.get(f"{root}/incidents/{inc['id']}/knowledge").json()
    assert any(ev["newStatus"] == "supported" and ev["previousStatus"] == "rejected" for ev in detail["reviewEvents"])


def test_workspace_knowledge_extraction_and_passage_filtering(tea_client, monkeypatch):
    client, sessions, headers, _ = tea_client
    monkeypatch.setattr(sources_api, "generate_analysis", lambda *_args, **_kwargs: None)
    root = "/api/v1/workspaces/org-tea-factory"

    doc1 = _create_note(
        client,
        headers,
        "org-tea-factory",
        "01_QMS-NCR-24-017.pdf",
        "Batch BOP-101 exceeded 6.5% export moisture limit in May 2024.",
    )
    doc2 = _create_note(
        client,
        headers,
        "org-tea-factory",
        "02_WH-ENV-24-006.pdf",
        "Warehouse Bay 2 dehumidifier DH-02 failed in April 2024. Engineering team scheduled HVAC retrofit CAPA.",
    )
    inc = client.post(
        f"{root}/incidents",
        headers=headers,
        json={
            "title": "Batch BOP-101 moisture exceedance",
            "description": "Batch BOP-101 exceeded 6.5% export moisture limit.",
            "occurredAt": "2024-05-10T09:00:00Z",
            "identifiers": [{"kind": "lot", "value": "BOP-101"}],
            "passageIds": [doc1["chunks"][0]["id"]],
        },
    ).json()

    mocked_extraction = {
        "summary": "Connected 2024 batch moisture incident to Warehouse Bay 2 dehumidifier fault and Engineering action.",
        "entities": [
            {
                "key_label": "E_DUP_INC",
                "kind": "incident",
                "title": "Batch BOP-101 moisture exceedance",
                "description": "Should reuse existing incident rather than creating an entity row.",
                "epistemic_category": "observed_fact",
                "occurred_date": "2024-05-10",
                "citations": [{"label": "P1", "quote": "Batch BOP-101 exceeded 6.5% export moisture limit in May 2024."}],
            },
            {
                "key_label": "E_CAUSE",
                "kind": "cause_hypothesis",
                "title": "Warehouse Bay 2 dehumidifier DH-02 failure",
                "description": "Dehumidifier failure may explain moisture pickup during storage.",
                "epistemic_category": "hypothesis",
                "occurred_date": "2024-04-15",
                "citations": [{"label": "P2", "quote": "Warehouse Bay 2 dehumidifier DH-02 failed in April 2024."}],
            },
            {
                "key_label": "E_TEAM",
                "kind": "department",
                "title": "Engineering team",
                "description": "Scheduled HVAC retrofit CAPA.",
                "epistemic_category": "observed_fact",
                "occurred_date": "2024-04-16",
                "citations": [{"label": "P2", "quote": "Engineering team scheduled HVAC retrofit CAPA."}],
            },
            {
                "key_label": "E_FAKE",
                "kind": "action",
                "title": "Fabricated action",
                "description": "Should be omitted because quote does not exist.",
                "epistemic_category": "observed_fact",
                "occurred_date": "",
                "citations": [{"label": "P2", "quote": "This sentence was invented by the model."}],
            },
        ],
        "relationships": [
            {
                "source_label": "INC1",
                "target_label": "E_CAUSE",
                "relationship_type": "POSSIBLY_CAUSED_BY",
                "epistemic_category": "hypothesis",
                "rationale": "Moisture exceedance in May followed DH-02 failure in April.",
                "citations": [
                    {"label": "P1", "quote": "Batch BOP-101 exceeded 6.5% export moisture limit in May 2024."},
                    {"label": "P2", "quote": "Warehouse Bay 2 dehumidifier DH-02 failed in April 2024."},
                ],
            },
            {
                "source_label": "E_TEAM",
                "target_label": "E_CAUSE",
                "relationship_type": "RESPONSIBLE_FOR",
                "epistemic_category": "observed_fact",
                "rationale": "Engineering scheduled HVAC retrofit for Bay 2.",
                "citations": [{"label": "P2", "quote": "Engineering team scheduled HVAC retrofit CAPA."}],
            },
            {
                "source_label": "E_FAKE",
                "target_label": "INC1",
                "relationship_type": "ADDRESSED_BY",
                "epistemic_category": "observed_fact",
                "rationale": "Should be dropped because E_FAKE was omitted.",
                "citations": [{"label": "P99", "quote": "Missing source"}],
            },
        ],
    }
    monkeypatch.setattr(gemini_comparison, "urlopen", _openrouter_ok(mocked_extraction))

    extract_res = client.post(f"{root}/knowledge-map/extract", headers=headers)
    assert extract_res.status_code == 200, extract_res.text
    extract_body = extract_res.json()
    assert extract_body["createdEntities"] == 2
    assert extract_body["proposedEdges"] == 2
    assert extract_body["omittedItems"] >= 2

    # Existing Incident must not be duplicated into Entity table
    with sessions() as db:
        entity_rows = db.scalars(
            select(Entity).where(Entity.organization_id == "org-tea-factory")
        ).all()
        assert {e.type for e in entity_rows} == {"cause_hypothesis", "department"}
        assert all((e.metadata_ or {}).get("reviewStatus") == "pending_review" for e in entity_rows)

        # Every extracted entity has pending_review hypothesis status / review workflow preserved
        cause_ent = next(e for e in entity_rows if e.type == "cause_hypothesis")
        assert (cause_ent.metadata_ or {}).get("assessmentStatus") == "under_investigation"

    # Default graph omits raw passages while retaining sources & cross-document links
    graph_default = client.get(f"{root}/knowledge-map/graph").json()
    default_kinds = {n["kind"] for n in graph_default["nodes"]}
    assert "passage" not in default_kinds
    assert {"incident", "cause_hypothesis", "department", "source"}.issubset(default_kinds)
    assert any(
        e["relationshipType"] == "POSSIBLY_CAUSED_BY"
        and e["reviewStatus"] == "pending_review"
        and e["sourceKey"] == f"incident:{inc['id']}"
        for e in graph_default["edges"]
    )

    # includePassages=true restores passage-level nodes when requested
    graph_passages = client.get(f"{root}/knowledge-map/graph?includePassages=true").json()
    assert any(n["kind"] == "passage" for n in graph_passages["nodes"])

