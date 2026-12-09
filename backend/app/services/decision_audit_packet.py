"""Audit packet assembly and Markdown/JSON export for decision records (AUD-01)."""

from datetime import date, datetime
import re
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Decision, DecisionReview, DecisionVersion, Incident, Organization
from app.models.base import utc_now
from app.schemas.decision import (
    AuditPacket,
    AuditPacketIncident,
    AuditPacketReview,
    AuditPacketVersion,
    AuditPacketWorkspace,
    DecisionFields,
    DecisionSummary,
    Identifier,
    Outcome,
)
from app.schemas.memory import EvidenceReferenceSchema
from app.services.decision_workflow import citation_references

AuditPacketFormat = Literal["markdown", "json"]

OUTCOME_LABELS: dict[Outcome, str] = {
    "approve": "Approved initial decision",
    "revise": "Approved revision",
    "reaffirm": "Reaffirmed",
    "defer": "Deferred",
}


def audit_packet_filename(title: str, decision_id: str, fmt: AuditPacketFormat) -> str:
    """Return a safe download filename for an exported audit packet."""
    slug = re.sub(r"[^A-Za-z0-9]+", "-", title).strip("-").lower()[:64]
    base = slug or f"decision-{decision_id[:8]}"
    ext = "md" if fmt == "markdown" else "json"
    return f"{base}-audit-packet.{ext}"


def _format_locator(item: EvidenceReferenceSchema) -> str:
    if item.locator:
        noun = {"page": "Page", "line": "Line", "record": "Record"}[item.locator.kind]
        if item.locator.start == item.locator.end:
            return f"{noun} {item.locator.start}"
        return f"{noun}s {item.locator.start}-{item.locator.end}"
    if item.page_number and item.page_number > 0:
        return f"Page {item.page_number}"
    return "Passage"


def _format_identifiers(identifiers: list[Identifier]) -> str:
    if not identifiers:
        return "None"
    return ", ".join(f"{item.kind.title()} {item.value}" for item in identifiers)


def _blockquote(text: str) -> list[str]:
    cleaned = text.strip()
    if not cleaned:
        return ["> *(empty)*"]
    return [f"> {line}" if line else ">" for line in cleaned.splitlines()]


def _format_evidence_lines(evidence: list[EvidenceReferenceSchema]) -> list[str]:
    if not evidence:
        return ["- No evidence passages attached."]
    lines: list[str] = []
    for index, item in enumerate(evidence, start=1):
        meta_parts = [_format_locator(item)]
        if item.section:
            meta_parts.append(item.section)
        if item.heading:
            meta_parts.append(item.heading)
        meta_parts.append(f"chunk #{item.source_chunk_id}")
        meta_parts.append(item.evidence_classification)
        lines.append(
            f"{index}. **{item.document_title}** (`{item.document_code}`) — {' · '.join(meta_parts)}"
        )
        lines.extend(f"   {quote_line}" for quote_line in _blockquote(item.excerpt))
    return lines


def _format_fields_lines(fields: DecisionFields) -> list[str]:
    effective = fields.effective_date.isoformat() if isinstance(fields.effective_date, date) else "—"
    return [
        f"- **Title:** {fields.title or '—'}",
        f"- **Authority:** {fields.authority or '—'}",
        f"- **Effective date:** {effective}",
        f"- **Scope:** {fields.scope or '—'}",
        f"- **Assumptions:** {fields.assumptions or '—'}",
        f"- **Review condition:** {fields.review_condition or '—'}",
        f"- **Affected assets or lots:** {_format_identifiers(fields.identifiers)}",
        "",
        "**Rationale**",
        "",
        *_blockquote(fields.rationale or "—"),
    ]


def _format_ts(value: datetime | None) -> str:
    return value.isoformat() if value else "—"


def build_audit_packet(db: Session, org_id: str, decision: Decision) -> AuditPacket:
    """Assemble the full decision audit packet (active vs historical versions, timeline, citations)."""
    rows = db.execute(
        select(Decision, DecisionVersion)
        .outerjoin(DecisionVersion, DecisionVersion.decision_id == Decision.id)
        .where(Decision.id == decision.id)
        .order_by(DecisionVersion.number.desc())
        .execution_options(populate_existing=True)
    ).all()
    decision = rows[0][0]
    version_rows = [row for _, row in rows if row is not None]
    review_rows = list(
        db.scalars(
            select(DecisionReview)
            .where(DecisionReview.decision_id == decision.id)
            .order_by(DecisionReview.created_at.asc(), DecisionReview.id.asc())
        )
    )
    organization = db.get(Organization, org_id)
    workspace_name = organization.name if organization else org_id

    incident_ids = list({row.incident_id for row in review_rows if row.incident_id})
    incidents_by_id: dict[str, Incident] = {}
    if incident_ids:
        incidents_by_id = {
            item.id: item
            for item in db.scalars(
                select(Incident).where(Incident.organization_id == org_id, Incident.id.in_(incident_ids))
            )
        }

    citations = citation_references(
        db,
        org_id,
        review_ids=[row.id for row in review_rows],
        version_ids=[row.id for row in version_rows],
    )
    version_numbers = {row.id: row.number for row in version_rows}

    versions = [
        AuditPacketVersion(
            id=row.id,
            number=row.number,
            is_active=row.id == decision.active_version_id,
            created_at=row.created_at,
            fields=DecisionFields.model_validate(row.fields),
            evidence=citations[row.id],
        )
        for row in version_rows
    ]
    active_version = next((item for item in versions if item.is_active), None)

    def _to_review(row: DecisionReview) -> AuditPacketReview:
        incident = incidents_by_id.get(row.incident_id) if row.incident_id else None
        label = OUTCOME_LABELS[row.outcome] if row.outcome else "Open draft review"
        return AuditPacketReview(
            id=row.id,
            revision=row.revision,
            status="closed" if row.closed_at else "open",
            outcome=row.outcome,
            outcome_label=label,
            reason=row.reason,
            reviewer_name=row.reviewer_name,
            created_at=row.created_at,
            closed_at=row.closed_at,
            base_version_number=version_numbers.get(row.base_version_id) if row.base_version_id else None,
            approved_version_number=version_numbers.get(row.approved_version_id) if row.approved_version_id else None,
            incident=(
                AuditPacketIncident(id=incident.id, title=incident.title, occurred_at=incident.occurred_at)
                if incident
                else None
            ),
            fields=DecisionFields.model_validate(row.draft),
            evidence=citations[row.id],
        )

    pending_row = next(
        (
            row
            for row in review_rows
            if row.closed_at is None and row.base_version_id == decision.active_version_id
        ),
        None,
    )
    timeline = [_to_review(row) for row in review_rows if row.closed_at is not None]
    open_review = _to_review(pending_row) if pending_row else None

    title = (
        active_version.fields.title
        if active_version
        else (open_review.fields.title if open_review else (timeline[-1].fields.title if timeline else decision.id))
    )
    summary = DecisionSummary(
        id=decision.id,
        title=title,
        active_version=active_version.number if active_version else None,
        has_open_review=open_review is not None,
        updated_at=decision.updated_at,
    )
    return AuditPacket(
        generated_at=utc_now(),
        workspace=AuditPacketWorkspace(id=org_id, name=workspace_name),
        decision=summary,
        active_version=active_version,
        versions=versions,
        timeline=timeline,
        open_review=open_review,
    )


def render_audit_packet_markdown(packet: AuditPacket) -> str:
    """Render an assembled AuditPacket into a readable Markdown report."""
    status_label = (
        f"Active version {packet.active_version.number}"
        if packet.active_version
        else "Draft (no approved version)"
    )
    lines: list[str] = [
        f"# Audit Packet: {packet.decision.title}",
        "",
        f"- **Workspace:** {packet.workspace.name} (`{packet.workspace.id}`)",
        f"- **Decision ID:** `{packet.decision.id}`",
        f"- **Current status:** {status_label}",
        f"- **Open review:** {'Yes' if packet.decision.has_open_review else 'No'}",
        f"- **Decision last updated:** {_format_ts(packet.decision.updated_at)}",
        f"- **Audit packet generated:** {_format_ts(packet.generated_at)}",
        "",
        "## Active Version",
        "",
    ]

    if packet.active_version:
        lines.append(
            f"### Version {packet.active_version.number} (Active — approved {_format_ts(packet.active_version.created_at)})"
        )
        lines.append("")
        lines.extend(_format_fields_lines(packet.active_version.fields))
        lines.extend(["", "**Cited evidence**", "", *_format_evidence_lines(packet.active_version.evidence)])
    else:
        lines.append("No approved active version exists yet; see Open Review below.")

    lines.extend(["", "## Approval & Review Timeline", ""])
    if not packet.timeline:
        lines.append("No closed review outcomes recorded yet.")
    else:
        for index, review in enumerate(packet.timeline, start=1):
            version_note = (
                f" -> Version {review.approved_version_number}"
                if review.approved_version_number is not None
                else (f" (against Version {review.base_version_number})" if review.base_version_number is not None else "")
            )
            lines.append(f"### {index}. {review.outcome_label}{version_note} — {_format_ts(review.closed_at)}")
            lines.append("")
            lines.append(f"- **Reviewer:** {review.reviewer_name or '—'}")
            lines.append(f"- **Outcome:** `{review.outcome}` ({review.outcome_label})")
            if review.incident:
                lines.append(
                    f"- **Triggered by incident:** {review.incident.title} (`{review.incident.id}`, occurred {_format_ts(review.incident.occurred_at)})"
                )
            lines.extend(["- **Reviewer reason:**", "", *_blockquote(review.reason or "—")])
            lines.extend(["", "**Evidence reviewed**", "", *_format_evidence_lines(review.evidence), ""])

    lines.extend(["## Version History (Active vs. Historical)", ""])
    if not packet.versions:
        lines.append("No approved versions have been recorded yet.")
    else:
        for version in packet.versions:
            tag = "ACTIVE" if version.is_active else "HISTORICAL"
            lines.append(f"### Version {version.number} [{tag}] — {_format_ts(version.created_at)}")
            lines.append("")
            lines.extend(_format_fields_lines(version.fields))
            lines.extend(["", "**Cited evidence**", "", *_format_evidence_lines(version.evidence), ""])

    if packet.open_review:
        lines.extend([
            "## Open Review (In Progress)",
            "",
            f"- **Review ID:** `{packet.open_review.id}` (revision {packet.open_review.revision})",
            f"- **Opened at:** {_format_ts(packet.open_review.created_at)}",
            f"- **Base version:** {packet.open_review.base_version_number or 'Initial draft'}",
        ])
        if packet.open_review.incident:
            lines.append(
                f"- **Linked incident:** {packet.open_review.incident.title} (`{packet.open_review.incident.id}`)"
            )
        lines.extend(["", *_format_fields_lines(packet.open_review.fields)])
        lines.extend(["", "**Attached draft evidence**", "", *_format_evidence_lines(packet.open_review.evidence)])

    return "\n".join(lines).rstrip() + "\n"
