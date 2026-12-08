"""Minimal test-only PostgreSQL workspace fixtures."""

from dataclasses import dataclass
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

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
    ExtractionRevision,
)


@dataclass(frozen=True)
class TestWorkspaceSummary:
    organization_id: str
    entities: int
    relationships: int
    relationship_evidence: int
    sources: int
    source_chunks: int
    events: int
    event_entities: int
    insights: int
    insight_evidence: int


def seed_test_workspace(
    session: Session,
    org_id: str = "org-alpha-test",
    org_name: str = "Alpha Engineering Archive",
) -> TestWorkspaceSummary:
    """Populate a minimal synthetic workspace exclusively inside the test database."""
    t1 = datetime(2024, 1, 10, 9, 0, tzinfo=timezone.utc)
    t2 = datetime(2024, 2, 14, 15, 30, tzinfo=timezone.utc)

    org = session.get(Organization, org_id)
    if org is None:
        org = Organization(
            id=org_id,
            name=org_name,
            slug=org_id,
            description="Synthetic archive for integration verification",
            disclaimer="Synthetic test-only fixture.",
            metadata_={"isEmpty": False, "region": "Test Region"},
        )
        session.add(org)
        session.flush()

    entities = [
        Entity(
            id="ENT-1",
            organization_id=org_id,
            type="decision",
            name="Primary Oversight Charter",
            code="DEC-01",
            department="Safety Oversight",
            description="Initial charter establishing engineering review procedures.",
            layout_hint={"x": 200.0, "y": 150.0},
            metadata_={"classification": "documented_fact"},
        ),
        Entity(
            id="ENT-2",
            organization_id=org_id,
            type="organizational_unit",
            name="Systems Assurance Unit",
            code="SAU-01",
            department="Safety Oversight",
            description="Independent engineering safety review directorate.",
            layout_hint={"x": 450.0, "y": 150.0},
            metadata_={},
        ),
        Entity(
            id="ENT-3",
            organization_id=org_id,
            type="finding",
            name="Reporting Line Audit Finding",
            code="FND-01",
            department="Audit",
            description="Audit finding identifying split reporting paths across centers.",
            layout_hint={"x": 450.0, "y": 360.0},
            metadata_={},
        ),
        Entity(
            id="ENT-4",
            organization_id=org_id,
            type="document",
            name="Charter Directive Memorandum",
            code="DOC-01",
            department="Safety Oversight",
            description="Signed policy directive without attached text chunks.",
            layout_hint={"x": 200.0, "y": 360.0},
            metadata_={},
        ),
    ]
    for entity in entities:
        if session.get(Entity, entity.id) is None:
            session.add(entity)

    sources = [
        Source(
            id="SRC-T1",
            organization_id=org_id,
            name="Charter Audit Report",
            file_type="PDF",
            department="Safety Oversight",
            source_url="https://example.invalid/reports/charter-audit.pdf",
            publisher="Alpha Review Board",
            publication_date="2024-02-14",
            citation_text="Alpha Review Board, Charter Audit Report, Section 2.1, p. 14.",
            checksum_sha256="a" * 64,
            retrieved_at=t2,
            status="completed",
            metadata_={
                "code": "AUD-01",
                "filename": "charter_audit_report.pdf",
                "fileSizeKb": 128,
                "uploadedBy": "Test Ingestion",
                "extractionSummary": "Extracted 2 entities and 1 substantiated relationship.",
                "pageCount": 24,
            },
            uploaded_at=t2,
        ),
        Source(
            id="SRC-T2",
            organization_id=org_id,
            name="Unreadable Scan Archive",
            file_type="PDF",
            department="Audit",
            source_url="https://example.invalid/reports/unreadable.pdf",
            publisher="Alpha Archive",
            status="failed",
            error_message="PDF text layer unavailable.",
            metadata_={
                "code": "AUD-02",
                "filename": "unreadable_scan.pdf",
                "fileSizeKb": 64,
                "uploadedBy": "Test Ingestion",
                "extractionSummary": "Text extraction failed due to encrypted scan.",
            },
            uploaded_at=t1,
        ),
    ]
    for src in sources:
        if session.get(Source, src.id) is None:
            session.add(src)
    session.flush()

    from sqlalchemy import select as sa_select

    existing_chunks = session.scalars(
        sa_select(SourceChunk).where(SourceChunk.source_id == "SRC-T1")
    ).all()
    if existing_chunks:
        chunk_1 = next(c for c in existing_chunks if c.chunk_index == 0)
        chunk_2 = next(c for c in existing_chunks if c.chunk_index == 1)
    else:
        revision = ExtractionRevision(source_id="SRC-T1", pipeline_version="fixture")
        session.add(revision)
        session.flush()
        chunk_1 = SourceChunk(
            source_id="SRC-T1", revision_id=revision.id,
            chunk_index=0,
            page_number=14,
            chapter_section="Section 2.1",
            heading="Oversight Authority",
            content="The Systems Assurance Unit retained advisory review status under program control.",
        )
        chunk_2 = SourceChunk(
            source_id="SRC-T1", revision_id=revision.id,
            chunk_index=1,
            page_number=18,
            chapter_section="Section 2.4",
            heading="Field Reporting Lines",
            content="Field assurance officers reported to regional directors rather than headquarters.",
        )
        session.add_all([chunk_1, chunk_2])
        session.flush()
    chunks = [chunk_1, chunk_2]

    relationships = [
        Relationship(
            id="REL-1",
            organization_id=org_id,
            source_entity_id="ENT-1",
            target_entity_id="ENT-2",
            type="IMPACTS",
            review_status="verified",
            evidence_status="supported",
            confidence=None,
            metadata_={
                "label": "Establishes",
                "description": "Charter established Systems Assurance Unit oversight scope.",
            },
        ),
        Relationship(
            id="REL-2",
            organization_id=org_id,
            source_entity_id="ENT-1",
            target_entity_id="ENT-4",
            type="DOCUMENTED_IN",
            review_status="verified",
            evidence_status="missing",
            confidence=None,
            metadata_={
                "label": "Documented In",
                "description": "Charter recorded in policy memorandum.",
            },
        ),
        Relationship(
            id="REL-3",
            organization_id=org_id,
            source_entity_id="ENT-3",
            target_entity_id="ENT-2",
            type="CONTRADICTS",
            review_status="proposed",
            evidence_status="unavailable",
            confidence=None,
            metadata_={
                "label": "Diverges From",
                "description": "Audit finding challenges direct-authority assumption.",
            },
        ),
    ]
    for rel in relationships:
        if session.get(Relationship, rel.id) is None:
            session.add(rel)
    session.flush()

    rel_evidence = [
        RelationshipEvidence(
            relationship_id="REL-1",
            source_id="SRC-T1",
            source_chunk_id=chunk_1.id,
            evidence_role="supports",
            evidence_classification="documented_fact",
            availability_status="available",
        ),
        RelationshipEvidence(
            relationship_id="REL-3",
            source_id="SRC-T2",
            source_chunk_id=None,
            evidence_role="challenges",
            evidence_classification="investigation_finding",
            availability_status="unavailable",
        ),
    ]
    for rev in rel_evidence:
        exists = session.scalar(
            sa_select(RelationshipEvidence).where(
                RelationshipEvidence.relationship_id == rev.relationship_id,
                RelationshipEvidence.source_id == rev.source_id,
                RelationshipEvidence.evidence_role == rev.evidence_role,
            )
        )
        if exists is None:
            session.add(rev)

    events = [
        Event(
            id="EVT-1",
            organization_id=org_id,
            type="decision",
            title="Primary Oversight Charter Issued",
            description="Engineering leadership adopted the initial oversight charter.",
            occurred_at=t1,
            recorded_at=t1,
            department="Safety Oversight",
            source_id="SRC-T1",
            metadata_={"evidenceCode": "AUD-01", "displayDate": "Jan 10, 2024"},
        ),
        Event(
            id="EVT-2",
            organization_id=org_id,
            type="assumption",
            title="Audit Identifies Dual Reporting Structure",
            description="Audit report found field units reported to regional directors.",
            occurred_at=t2,
            recorded_at=t2,
            department="Audit",
            source_id="SRC-T1",
            metadata_={"evidenceCode": "AUD-01", "displayDate": "Feb 14, 2024"},
        ),
    ]
    for evt in events:
        if session.get(Event, evt.id) is None:
            session.add(evt)
    session.flush()

    event_entities = [
        EventEntity(event_id="EVT-1", entity_id="ENT-1", role="primary"),
        EventEntity(event_id="EVT-1", entity_id="ENT-4", role="related"),
        EventEntity(event_id="EVT-2", entity_id="ENT-3", role="primary"),
        EventEntity(event_id="EVT-2", entity_id="ENT-2", role="related"),
    ]
    for link in event_entities:
        if session.get(EventEntity, (link.event_id, link.entity_id)) is None:
            session.add(link)

    insights = [
        MemoryInsight(
            id="INS-1",
            organization_id=org_id,
            type="Institutional Oversight Drift",
            evidence_classification="analyst_synthesis",
            status="open",
            severity="high",
            title="Advisory Oversight vs Direct Authority",
            description="Audit evidence shows field reporting lines diverged from direct HQ oversight.",
            confidence=None,
            metadata_={
                "code": "SYN-01",
                "department": "Safety Oversight",
                "reasoning": "Section 2.4 indicates field officers reported locally.",
                "relatedDecisionId": "ENT-1",
                "affectedEntityIds": ["ENT-1", "ENT-2", "ENT-3"],
                "originalAssumption": {
                    "label": "Charter Assumption",
                    "value": "Headquarters oversight authority",
                    "sourceCode": "AUD-01",
                    "sourceTitle": "Charter Audit Report",
                    "date": "Jan 2024",
                    "pageRef": "p. 14",
                },
                "newEvidence": {
                    "label": "Audit Finding",
                    "value": "Regional director reporting lines retained",
                    "sourceCode": "AUD-01",
                    "sourceTitle": "Charter Audit Report",
                    "date": "Feb 2024",
                    "pageRef": "p. 18",
                },
            },
        ),
        MemoryInsight(
            id="INS-2",
            organization_id=org_id,
            type="Documentation Coverage",
            evidence_classification="analyst_synthesis",
            status="monitoring",
            severity="medium",
            title="Pending Scan Archive Verification",
            description="Encrypted scan prevented text-chunk extraction.",
            confidence=None,
            metadata_={
                "code": "SYN-02",
                "department": "Audit",
                "reasoning": "Source scan remains unreadable.",
                "relatedDecisionId": "ENT-4",
                "affectedEntityIds": ["ENT-4"],
                "originalAssumption": {
                    "label": "Expected Archive",
                    "value": "Searchable PDF transcript",
                    "sourceCode": "AUD-02",
                    "sourceTitle": "Unreadable Scan Archive",
                    "date": "Jan 2024",
                },
                "newEvidence": {
                    "label": "Ingestion Status",
                    "value": "Missing text layer",
                    "sourceCode": "AUD-02",
                    "sourceTitle": "Unreadable Scan Archive",
                    "date": "Jan 2024",
                },
            },
        ),
    ]
    for ins in insights:
        if session.get(MemoryInsight, ins.id) is None:
            session.add(ins)
    session.flush()

    insight_evidence = [
        InsightEvidence(
            insight_id="INS-1",
            organization_id="org-alpha-test",
            source_id="SRC-T1",
            source_chunk_id=chunk_1.id,
            evidence_role="contextual",
            evidence_classification="documented_fact",
        ),
        InsightEvidence(
            insight_id="INS-1",
            organization_id="org-alpha-test",
            source_id="SRC-T1",
            source_chunk_id=chunk_2.id,
            evidence_role="challenges",
            evidence_classification="investigation_finding",
        ),
    ]
    for iev in insight_evidence:
        if (
            session.scalar(
                select(InsightEvidence.id).filter_by(
                    insight_id=iev.insight_id,
                    source_id=iev.source_id,
                    source_chunk_id=iev.source_chunk_id,
                    evidence_role=iev.evidence_role,
                )
            )
            is None
        ):
            session.add(iev)

    session.flush()
    return TestWorkspaceSummary(
        organization_id=org_id,
        entities=len(entities),
        relationships=len(relationships),
        relationship_evidence=len(rel_evidence),
        sources=len(sources),
        source_chunks=len(chunks),
        events=len(events),
        event_entities=len(event_entities),
        insights=len(insights),
        insight_evidence=len(insight_evidence),
    )
