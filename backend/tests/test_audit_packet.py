"""Unit tests for decision audit packet filename and Markdown rendering."""

from datetime import date, datetime, timezone

from app.schemas.decision import (
    AuditPacket,
    AuditPacketIncident,
    AuditPacketReview,
    AuditPacketVersion,
    AuditPacketWorkspace,
    DecisionFields,
    DecisionSummary,
    Identifier,
)
from app.schemas.memory import EvidenceReferenceSchema, PassageLocator
from app.services.decision_audit_packet import audit_packet_filename, render_audit_packet_markdown


def _sample_evidence() -> EvidenceReferenceSchema:
    return EvidenceReferenceSchema(
        id="chunk-42",
        source_id="src-1",
        source_chunk_id=42,
        organization_id="org-alpha",
        revision_id=1,
        document_code="SOP-12",
        document_title="Seal Inspection Standard",
        locator=PassageLocator(kind="line", start=10, end=14),
        page_number=None,
        pdf_page=None,
        verbatim=True,
        section="Section 3",
        heading="Inspection cadence",
        excerpt="Inspect O-ring seals every 90 operating hours.\nReplace on first wear.",
        evidence_classification="documented_fact",
        publication_date="2026-01-15",
        captured_at="2026-09-01T10:00:00Z",
    )


def test_audit_packet_filename_sanitizes_title_and_extension() -> None:
    assert audit_packet_filename("Inspection interval / Line 2!", "dec-12345678", "markdown") == (
        "inspection-interval-line-2-audit-packet.md"
    )
    assert audit_packet_filename("!!!", "dec-12345678", "json") == (
        "decision-dec-1234-audit-packet.json"
    )


def test_render_audit_packet_markdown_highlights_active_vs_historical_timeline_and_citations() -> None:
    ts1 = datetime(2026, 9, 1, 9, 0, tzinfo=timezone.utc)
    ts2 = datetime(2026, 9, 10, 14, 30, tzinfo=timezone.utc)
    ev = _sample_evidence()
    v1_fields = DecisionFields(
        title="Inspection interval",
        rationale="Initial baseline",
        assumptions="Normal wear",
        scope="Line 2",
        authority="Ops Lead",
        effective_date=date(2026, 9, 1),
        review_condition="Any seal failure",
        identifiers=[Identifier(kind="asset", value="007-A")],
    )
    v2_fields = DecisionFields(
        title="Shorter inspection interval",
        rationale="Reduced interval after seal wear",
        assumptions="Higher load cycle",
        scope="Line 2",
        authority="Chief Engineer",
        effective_date=date(2026, 9, 10),
        review_condition="Any anomaly",
        identifiers=[Identifier(kind="asset", value="007-A")],
    )
    v1 = AuditPacketVersion(
        id="ver-1", number=1, is_active=False, created_at=ts1, fields=v1_fields, evidence=[ev],
    )
    v2 = AuditPacketVersion(
        id="ver-2", number=2, is_active=True, created_at=ts2, fields=v2_fields, evidence=[ev],
    )
    packet = AuditPacket(
        generated_at=ts2,
        workspace=AuditPacketWorkspace(id="org-alpha", name="Alpha Operations"),
        decision=DecisionSummary(
            id="dec-1",
            title="Shorter inspection interval",
            active_version=2,
            has_open_review=False,
            updated_at=ts2,
            status="active",
            archived_at=None,
            review_due=False,
            missing_evidence=False,
        ),
        active_version=v2,
        versions=[v2, v1],
        timeline=[
            AuditPacketReview(
                id="rev-1",
                revision=2,
                status="closed",
                outcome="approve",
                outcome_label="Approved initial decision",
                reason="Baseline established",
                reviewer_name="Alice",
                created_at=ts1,
                closed_at=ts1,
                base_version_number=None,
                approved_version_number=1,
                incident=None,
                fields=v1_fields,
                evidence=[ev],
            ),
            AuditPacketReview(
                id="rev-2",
                revision=2,
                status="closed",
                outcome="revise",
                outcome_label="Approved revision",
                reason="Seal failed before interval",
                reviewer_name="Bob",
                created_at=ts2,
                closed_at=ts2,
                base_version_number=1,
                approved_version_number=2,
                incident=AuditPacketIncident(id="inc-1", title="Seal failure", occurred_at=ts2),
                fields=v2_fields,
                evidence=[ev],
            ),
        ],
        open_review=None,
    )

    markdown = render_audit_packet_markdown(packet)
    assert "# Audit Packet: Shorter inspection interval" in markdown
    assert "Alpha Operations (`org-alpha`)" in markdown
    assert "### Version 2 (Active —" in markdown
    assert "### Version 2 [ACTIVE]" in markdown
    assert "### Version 1 [HISTORICAL]" in markdown
    assert "1. Approved initial decision -> Version 1" in markdown
    assert "2. Approved revision -> Version 2" in markdown
    assert "Seal failed before interval" in markdown
    assert "Seal failure (`inc-1`" in markdown
    assert "**Seal Inspection Standard** (`SOP-12`) — Lines 10-14" in markdown
    assert "> Inspect O-ring seals every 90 operating hours." in markdown
    assert "> Replace on first wear." in markdown
