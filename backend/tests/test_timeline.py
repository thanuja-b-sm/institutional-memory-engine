"""PostgreSQL integration tests for Organizational Timeline, Initiatives, Accountability, and Execution Intelligence."""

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

from app.api.v1 import sources as sources_api
from app.core.config import REPO_ROOT, Settings, get_settings
from app.core.database import get_db
from app.core.security import hash_password
from app.main import create_application
from app.models import Organization, OrganizationMembership, TimelineAssignment, TimelineItem, User
from app.services import gemini_comparison

TEST_ORIGIN = "http://127.0.0.1:5173"
TEST_PEPPER = "dedicated-timeline-test-pepper"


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
def timeline_env(
    test_db_url: str, tmp_path
) -> Generator[tuple[TestClient, TestClient, TestClient, sessionmaker[Session], Settings], None, None]:
    engine = create_engine(test_db_url, pool_pre_ping=True, future=True)
    with engine.begin() as conn:
        conn.execute(
            text(
                "TRUNCATE TABLE timeline_history, timeline_dependencies, timeline_assignments, "
                "timeline_items, initiatives, login_rate_limits, user_sessions, organization_memberships, "
                "users, insight_evidence, event_entities, relationship_evidence, "
                "source_chunks, memory_insights, events, relationships, sources, "
                "entities, organizations RESTART IDENTITY CASCADE"
            )
        )
    factory = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    with factory() as session:
        with session.begin():
            session.add_all(
                [
                    Organization(id="org-tea", name="Highland Tea Factory", slug="org-tea", metadata_={"isEmpty": False}),
                    Organization(id="org-other", name="Coastal Rubber Mill", slug="org-other", metadata_={"isEmpty": False}),
                    User(id="usr-owner", email="owner@tea.test", full_name="Nimali Jayawardena", password_hash=hash_password("pass-owner"), is_active=True),
                    User(id="usr-member", email="member@tea.test", full_name="Kasun Perera", password_hash=hash_password("pass-member"), is_active=True),
                    User(id="usr-viewer", email="viewer@tea.test", full_name="Ruwan Silva", password_hash=hash_password("pass-viewer"), is_active=True),
                    User(id="usr-outsider", email="other@mill.test", full_name="External Mill User", password_hash=hash_password("pass-outsider"), is_active=True),
                ]
            )
            session.flush()
            session.add_all(
                [
                    OrganizationMembership(id="m-owner", user_id="usr-owner", organization_id="org-tea", role="owner"),
                    OrganizationMembership(id="m-member", user_id="usr-member", organization_id="org-tea", role="member"),
                    OrganizationMembership(id="m-viewer", user_id="usr-viewer", organization_id="org-tea", role="viewer"),
                    OrganizationMembership(id="m-outsider", user_id="usr-outsider", organization_id="org-other", role="owner"),
                ]
            )

    settings = Settings(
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
    app = create_application(settings)

    def override_get_db() -> Generator[Session, None, None]:
        with factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_settings] = lambda: settings

    def make_client(email: str, password: str) -> TestClient:
        c = TestClient(app)
        res = c.post("/api/v1/auth/login", json={"email": email, "password": password}, headers={"Origin": TEST_ORIGIN})
        assert res.status_code == 200
        c.headers.update({"Origin": TEST_ORIGIN, "X-CSRF-Token": res.json()["csrfToken"]})
        return c

    with make_client("owner@tea.test", "pass-owner") as owner_c, make_client("member@tea.test", "pass-member") as member_c, make_client("viewer@tea.test", "pass-viewer") as viewer_c:
        yield owner_c, member_c, viewer_c, factory, settings

    engine.dispose()


def test_initiative_activities_milestones_plan_vs_actual_reassignment_and_dependencies(timeline_env, monkeypatch):
    owner_c, member_c, viewer_c, factory, _ = timeline_env
    monkeypatch.setattr(sources_api, "generate_analysis", lambda *_args, **_kwargs: None)
    root = "/api/v1/workspaces/org-tea"

    # Existing IME incident + decision must project onto history side without duplication
    note_src = owner_c.post(
        "/api/v1/sources/note",
        json={"organizationId": "org-tea", "title": "WH-ENV-24-006", "text": "Warehouse Bay 2 humidity spiked to 78%."},
    ).json()
    note = owner_c.get(f"/api/v1/sources/{note_src['id']}", params={"organizationId": "org-tea"}).json()
    inc = owner_c.post(
        f"{root}/incidents",
        json={
            "title": "Batch BOP-101 moisture exceedance",
            "description": "Export batch measured 8.4% moisture.",
            "occurredAt": "2024-05-10T09:00:00Z",
            "identifiers": [{"kind": "lot", "value": "BOP-101"}],
            "passageIds": [note["chunks"][0]["id"]],
        },
    ).json()
    dec = owner_c.post(f"{root}/decisions", json={"title": "Upgrade Bay 2 Dehumidifiers", "incidentId": inc["id"]}).json()
    fnd_res = owner_c.post(
        "/api/v1/insights",
        params={"organizationId": "org-tea"},
        json={
            "title": "Bay 2 humidity exceeds 60% target",
            "summary": "Environmental log showed Bay 2 relative humidity spiking to 78%.",
            "chunkIds": [note["chunks"][0]["id"]],
        },
    )
    assert fnd_res.status_code == 200 or fnd_res.status_code == 201, fnd_res.text

    # Create organizational initiative with owner & teams
    init_res = owner_c.post(
        f"{root}/timeline/initiatives",
        json={
            "title": "Warehouse Quality Improvement Programme",
            "description": "Stabilize storage humidity across export warehouses.",
            "objectives": "Keep Bay 2 relative humidity below 60% year-round.",
            "priority": "high",
            "status": "approved",
            "plannedStart": "2026-01-05",
            "plannedEnd": "2026-03-31",
            "datePrecision": "month",
            "periodLabel": "Q1 2026",
            "expectedOutcome": "Zero storage moisture NCRs.",
            "ownerUserId": "usr-owner",
            "teams": ["Quality", "Maintenance"],
            "relatedRecords": [
                {"kind": "incident", "id": inc["id"], "title": inc["title"]},
                {"kind": "decision", "id": dec["id"], "title": "Upgrade Bay 2 Dehumidifiers"},
            ],
        },
    )
    assert init_res.status_code == 201, init_res.text
    initiative = init_res.json()
    assert initiative["ownerName"] == "Nimali Jayawardena"
    assert initiative["plannedByName"] == "Nimali Jayawardena"
    assert initiative["approvedByName"] == "Nimali Jayawardena"

    # Invalid date range is rejected
    bad_range = owner_c.post(
        f"{root}/timeline/items",
        json={
            "initiativeId": initiative["id"],
            "itemKind": "activity",
            "title": "Invalid window",
            "plannedStart": "2026-02-10",
            "plannedEnd": "2026-01-05",
        },
    )
    assert bad_range.status_code == 400

    # Activity 1: Warehouse inspection (completed late vs original plan)
    inspect_res = owner_c.post(
        f"{root}/timeline/items",
        json={
            "initiativeId": initiative["id"],
            "itemKind": "activity",
            "activityType": "inspection",
            "title": "Warehouse Bay 2 inspection",
            "priority": "high",
            "status": "planned",
            "plannedStart": "2026-01-05",
            "plannedEnd": "2026-01-10",
            "datePrecision": "exact",
            "expectedOutcome": "Baseline damper and ducting report.",
            "relatedIncidentId": inc["id"],
            "assignments": [
                {"role": "accountable_owner", "assigneeUserId": "usr-owner"},
                {"role": "responsible_person", "assigneeUserId": "usr-member"},
                {"role": "responsible_team", "teamName": "Quality"},
                {"role": "contributor", "assigneeName": "Bandara (External HVAC)", "isExternalUnverified": True},
            ],
        },
    )
    assert inspect_res.status_code == 201, inspect_res.text
    inspect_item = inspect_res.json()
    assert any(a["isExternalUnverified"] and a["assigneeName"] == "Bandara (External HVAC)" for a in inspect_item["assignments"])

    # Revise target date -> original plannedEnd MUST stay 2026-01-10!
    revised = owner_c.patch(
        f"{root}/timeline/items/{inspect_item['id']}",
        json={
            "revisedEnd": "2026-01-12",
            "revisionReason": "Awaiting night-shift humidity logs.",
            "status": "in_progress",
        },
    )
    assert revised.status_code == 200, revised.text
    rev_body = revised.json()
    assert rev_body["plannedEnd"].startswith("2026-01-10")
    assert rev_body["revisedEnd"].startswith("2026-01-12")
    assert rev_body["revisionReason"] == "Awaiting night-shift humidity logs."

    # Complete on 2026-01-14 -> 4 days delay vs original plannedEnd
    completed = member_c.patch(
        f"{root}/timeline/items/{inspect_item['id']}",
        json={
            "status": "completed",
            "actualEnd": "2026-01-14",
            "delayReason": "Lab hygrometer recalibration delayed inspection signoff.",
            "actualOutcome": "Confirmed two condenser fans degraded.",
        },
    )
    assert completed.status_code == 200, completed.text
    comp_body = completed.json()
    assert comp_body["delayDays"] == 4
    assert comp_body["actualOutcome"] == "Confirmed two condenser fans degraded."
    assert any(h["eventType"] == "date_revised" for h in comp_body["history"])

    # Milestone 2: Equipment installation (overdue open item, no delay reason recorded yet)
    install_res = owner_c.post(
        f"{root}/timeline/items",
        json={
            "initiativeId": initiative["id"],
            "itemKind": "milestone",
            "activityType": "installation",
            "title": "Equipment installation completed",
            "priority": "critical",
            "status": "approved",
            "plannedStart": "2025-01-20",
            "plannedEnd": "2025-02-01",
            "datePrecision": "approximate",
            "periodLabel": "Late Jan 2025",
            "relatedDecisionId": dec["id"],
            "assignments": [
                {"role": "accountable_owner", "assigneeUserId": "usr-member"},
                {"role": "responsible_team", "teamName": "Maintenance"},
            ],
        },
    )
    assert install_res.status_code == 201, install_res.text
    install_item = install_res.json()
    assert install_item["isOverdue"] is True
    assert install_item["delayDays"] >= 1

    # Reassign responsible_person while preserving previous assignee history!
    reassigned = owner_c.post(
        f"{root}/timeline/items/{install_item['id']}/assignments",
        json={
            "role": "accountable_owner",
            "assigneeUserId": "usr-owner",
            "reason": "Escalated to QA owner during procurement handover.",
        },
    )
    assert reassigned.status_code == 200, reassigned.text
    assns = reassigned.json()["assignments"]
    inactive_owners = [a for a in assns if a["role"] == "accountable_owner" and not a["active"]]
    active_owners = [a for a in assns if a["role"] == "accountable_owner" and a["active"]]
    assert len(inactive_owners) == 1 and inactive_owners[0]["assigneeName"] == "Kasun Perera"
    assert len(active_owners) == 1 and active_owners[0]["assigneeName"] == "Nimali Jayawardena"

    # Dependency management & cycle rejection
    dep_ok = owner_c.post(
        f"{root}/timeline/items/{install_item['id']}/dependencies",
        json={"targetItemId": inspect_item["id"], "dependencyType": "depends_on", "note": "Requires inspection baseline."},
    )
    assert dep_ok.status_code == 201, dep_ok.text
    dep_cycle = owner_c.post(
        f"{root}/timeline/items/{inspect_item['id']}/dependencies",
        json={"targetItemId": install_item["id"], "dependencyType": "depends_on"},
    )
    assert dep_cycle.status_code == 400
    assert "circular" in dep_cycle.json()["detail"].lower()

    # Unified feed integrates history + execution + patterns + initiative progress
    feed = viewer_c.get(f"{root}/timeline").json()
    assert feed["overview"]["historicalEvents"] == 3  # incident + decision + finding (zero duplication)
    finding_entry = next(e for e in feed["entries"] if e["entryKind"] == "finding")
    assert "humidity spiked to 78%" in (finding_entry["evidenceRefs"][0]["quote"] or "")
    assert feed["overview"]["completed"] == 1
    assert feed["overview"]["overdue"] == 1
    assert feed["overview"]["totalInitiatives"] == 1
    assert feed["initiatives"][0]["progressPercent"] == 50
    pattern_keys = {p["patternKey"] for p in feed["patterns"]}
    assert {"postponed_targets", "late_completion", "responsibility_handoffs", "unexplained_delays"}.issubset(pattern_keys)

    # Confirm Incident and Decision were NOT duplicated in timeline_items table
    with factory() as db:
        raw_items = db.scalars(select(TimelineItem).where(TimelineItem.organization_id == "org-tea")).all()
        assert len(raw_items) == 2
        all_assn = db.scalars(select(TimelineAssignment).where(TimelineAssignment.organization_id == "org-tea")).all()
        assert any(not a.active for a in all_assn)


def test_timeline_rbac_workspace_isolation_and_assignee_validation(timeline_env):
    owner_c, member_c, viewer_c, _factory, _ = timeline_env
    root = "/api/v1/workspaces/org-tea"

    # Cross-workspace read/write blocked (403)
    assert owner_c.get("/api/v1/workspaces/org-other/timeline").status_code == 403
    assert owner_c.post("/api/v1/workspaces/org-other/timeline/items", json={"title": "Unauthorized"}).status_code == 403

    # Viewer cannot create items or initiatives (403)
    assert viewer_c.post(f"{root}/timeline/initiatives", json={"title": "Viewer init"}).status_code == 403
    assert viewer_c.post(f"{root}/timeline/items", json={"title": "Viewer activity"}).status_code == 403

    # Member can propose draft/planned item, CANNOT approve or cancel commitments directly (403)
    assert member_c.post(f"{root}/timeline/items", json={"title": "Approved without admin", "status": "approved"}).status_code == 403
    draft_item = member_c.post(f"{root}/timeline/items", json={"title": "Member draft task", "status": "pending_approval"}).json()
    assert member_c.patch(f"{root}/timeline/items/{draft_item['id']}", json={"status": "approved"}).status_code == 403
    assert member_c.patch(f"{root}/timeline/items/{draft_item['id']}", json={"status": "cancelled"}).status_code == 403

    # Owner CAN approve
    assert owner_c.patch(f"{root}/timeline/items/{draft_item['id']}", json={"status": "approved"}).status_code == 200

    # Assigning user outside workspace is rejected (400)
    bad_member = owner_c.post(
        f"{root}/timeline/items/{draft_item['id']}/assignments",
        json={"role": "responsible_person", "assigneeUserId": "usr-outsider"},
    )
    assert bad_member.status_code == 400
    assert "not an active member" in bad_member.json()["detail"].lower()


def _openrouter_ok(payload_obj: dict):
    class FakeResp:
        headers = {"x-openrouter-request-id": "or-tl-test"}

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


def test_ai_timeline_extraction_review_partial_dates_and_openrouter_errors(timeline_env, monkeypatch):
    owner_c, member_c, _viewer_c, _factory, _ = timeline_env
    monkeypatch.setattr(sources_api, "generate_analysis", lambda *_args, **_kwargs: None)
    root = "/api/v1/workspaces/org-tea"

    note_src = owner_c.post(
        "/api/v1/sources/note",
        json={
            "organizationId": "org-tea",
            "title": "04_RCA-CAPA-25-014_Cross_Functional_Review.pdf",
            "text": (
                "Cross-functional CAPA meeting on February 2025 proposed replacing Bay 2 dehumidifier coil. "
                "D. Perera from Engineering mentioned evaluating dryer thermometer calibration during Q2 2025. "
                "Batch BOP-101 moisture incident occurred in 2024."
            ),
        },
    ).json()

    owner_c.post(
        f"{root}/incidents",
        json={
            "title": "Batch BOP-101 moisture incident",
            "description": "Batch BOP-101 failed moisture limit.",
            "occurredAt": "2024-05-10T09:00:00Z",
            "identifiers": [],
            "passageIds": [],
        },
    )

    mocked = {
        "summary": "Extracted cross-functional CAPA proposal and calibration review.",
        "items": [
            {
                "key_label": "T_HIST_DUP",
                "category": "historical_event",
                "item_kind": "event",
                "title": "Batch BOP-101 moisture incident",
                "description": "Matches existing Incident record so must not duplicate.",
                "activity_type": "incident",
                "priority": "high",
                "planned_date": "2024",
                "actual_date": "2024",
                "date_precision": "year",
                "period_label": "2024",
                "expected_outcome": "",
                "initiative_title": "",
                "role_hints": [],
                "depends_on_labels": [],
                "citations": [{"label": "P1", "quote": "Batch BOP-101 moisture incident occurred in 2024."}],
            },
            {
                "key_label": "T_COIL",
                "category": "proposed_activity",
                "item_kind": "activity",
                "title": "Replace Bay 2 dehumidifier coil",
                "description": "Proposed in Feb 2025 CAPA review; requires management signoff.",
                "activity_type": "installation",
                "priority": "high",
                "planned_date": "2025-02",
                "actual_date": "",
                "date_precision": "month",
                "period_label": "February 2025",
                "expected_outcome": "Restore Bay 2 RH below 60%.",
                "initiative_title": "Warehouse Moisture CAPA 2025",
                "role_hints": [
                    {"role": "responsible_team", "person_or_team": "Engineering", "team_name": "Engineering"},
                    {"role": "responsible_person", "person_or_team": "D. Perera", "team_name": "Engineering"},
                ],
                "depends_on_labels": [],
                "citations": [{"label": "P1", "quote": "proposed replacing Bay 2 dehumidifier coil."}],
            },
            {
                "key_label": "T_CAL",
                "category": "review",
                "item_kind": "review",
                "title": "Evaluate dryer thermometer calibration",
                "description": "Mentioned for Q2 2025.",
                "activity_type": "verification",
                "priority": "medium",
                "planned_date": "",
                "actual_date": "",
                "date_precision": "quarter",
                "period_label": "Q2 2025",
                "expected_outcome": "Verify exhaust sensor accuracy.",
                "initiative_title": "Warehouse Moisture CAPA 2025",
                "role_hints": [],
                "depends_on_labels": ["T_COIL"],
                "citations": [{"label": "P1", "quote": "evaluating dryer thermometer calibration during Q2 2025."}],
            },
            {
                "key_label": "T_FAKE",
                "category": "approved_commitment",
                "item_kind": "milestone",
                "title": "Fabricated executive commitment",
                "description": "Unverified quote must be rejected.",
                "activity_type": "general",
                "priority": "low",
                "planned_date": "2026-01-01",
                "actual_date": "",
                "date_precision": "exact",
                "period_label": "",
                "expected_outcome": "",
                "initiative_title": "",
                "role_hints": [],
                "depends_on_labels": [],
                "citations": [{"label": "P1", "quote": "Quote does not exist in source text."}],
            },
        ],
    }

    monkeypatch.setattr(gemini_comparison, "urlopen", _openrouter_ok(mocked))
    ext_res = member_c.post(f"{root}/timeline/extract", json={"sourceId": note_src["id"]})
    assert ext_res.status_code == 200, ext_res.text
    ext_body = ext_res.json()
    assert ext_body["suggestedInitiatives"] == 1
    assert ext_body["suggestedItems"] == 2
    assert ext_body["historicalMatches"] == 1
    assert ext_body["omittedItems"] >= 2

    coil = next(s for s in ext_body["createdSuggestions"] if s["title"] == "Replace Bay 2 dehumidifier coil")
    assert coil["reviewState"] == "pending_review"
    assert coil["status"] == "pending_approval"
    assert coil["datePrecision"] == "month"
    assert coil["periodLabel"] == "February 2025"
    assert any(a["assigneeName"] == "D. Perera" and a["isExternalUnverified"] for a in coil["assignments"])

    cal = next(s for s in ext_body["createdSuggestions"] if s["title"] == "Evaluate dryer thermometer calibration")
    assert cal["datePrecision"] == "quarter"
    assert cal["periodLabel"] == "Q2 2025"
    assert len(cal["dependencies"]) == 1

    # Duplicate re-extraction omits already suggested items cleanly
    dup_res = member_c.post(f"{root}/timeline/extract", json={"sourceId": note_src["id"]})
    assert dup_res.status_code == 200
    assert dup_res.json()["suggestedItems"] == 0

    # Member CANNOT approve AI suggestion (403); Owner CAN approve and confirm date
    assert member_c.post(f"{root}/timeline/items/{coil['id']}/review", json={"decision": "approve"}).status_code == 403
    approved = owner_c.post(
        f"{root}/timeline/items/{coil['id']}/review",
        json={
            "decision": "approve",
            "plannedStart": "2025-02-10",
            "plannedEnd": "2025-02-18",
            "datePrecision": "exact",
            "note": "Confirmed schedule at Feb CAPA board.",
        },
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["reviewState"] == "approved"
    assert approved.json()["status"] == "approved"
    assert approved.json()["datePrecision"] == "exact"

    # Malformed OpenRouter JSON & HTTP 429 are handled cleanly without exposing secrets
    monkeypatch.setattr(gemini_comparison, "urlopen", _openrouter_ok({"wrong": []}))
    assert owner_c.post(f"{root}/timeline/extract", json={}).status_code == 502

    def raise_429(req, timeout):
        raise HTTPError(req.full_url, 429, "Too Many Requests", Message(), BytesIO(b'{"error":"secret"}'))

    monkeypatch.setattr(gemini_comparison, "urlopen", raise_429)
    monkeypatch.setattr(gemini_comparison.time, "sleep", lambda _d: None)
    err_429 = owner_c.post(f"{root}/timeline/extract", json={})
    assert err_429.status_code == 429 or err_429.status_code == 502
    assert "secret" not in err_429.text
