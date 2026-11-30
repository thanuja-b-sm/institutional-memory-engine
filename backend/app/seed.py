"""Idempotent CLI seeder loading Nexora organizational fixtures into PostgreSQL."""

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
import json
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import REPO_ROOT
from app.core.database import get_session_factory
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

DEFAULT_FIXTURES_DIR = REPO_ROOT / "data" / "sample" / "nexora"


@dataclass
class SeedSummary:
    """Counts of seeded records per domain table."""

    organizations: int = 0
    entities: int = 0
    sources: int = 0
    source_chunks: int = 0
    relationships: int = 0
    relationship_evidence: int = 0
    events: int = 0
    event_entities: int = 0
    memory_insights: int = 0
    insight_evidence: int = 0


def _parse_dt(value: str | None) -> datetime | None:
    if value is None:
        return None
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def _load_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def _upsert_organization(session: Session, data: dict[str, Any]) -> None:
    existing = session.get(Organization, data["id"])
    if existing is None:
        session.add(
            Organization(
                id=data["id"],
                name=data["name"],
                slug=data["slug"],
                description=data.get("description"),
                metadata_=data.get("metadata", {}),
            )
        )
    else:
        existing.name = data["name"]
        existing.slug = data["slug"]
        existing.description = data.get("description")
        existing.metadata_ = data.get("metadata", {})


def _upsert_entities(session: Session, rows: list[dict[str, Any]]) -> int:
    for row in rows:
        existing = session.get(Entity, row["id"])
        created_at = _parse_dt(row.get("created_at"))
        updated_at = _parse_dt(row.get("updated_at"))
        if existing is None:
            kwargs: dict[str, Any] = {
                "id": row["id"],
                "organization_id": row["organization_id"],
                "type": row["type"],
                "name": row["name"],
                "code": row.get("code"),
                "description": row.get("description"),
                "department": row.get("department"),
                "metadata_": row.get("metadata", {}),
                "layout_hint": row.get("layout_hint"),
            }
            if created_at is not None:
                kwargs["created_at"] = created_at
            if updated_at is not None:
                kwargs["updated_at"] = updated_at
            session.add(Entity(**kwargs))
        else:
            existing.organization_id = row["organization_id"]
            existing.type = row["type"]
            existing.name = row["name"]
            existing.code = row.get("code")
            existing.description = row.get("description")
            existing.department = row.get("department")
            existing.metadata_ = row.get("metadata", {})
            existing.layout_hint = row.get("layout_hint")
            if updated_at is not None:
                existing.updated_at = updated_at
    return len(rows)


def _upsert_sources_and_chunks(
    session: Session,
    rows: list[dict[str, Any]],
) -> tuple[int, int, dict[str, int]]:
    chunk_count = 0
    primary_chunk_by_source: dict[str, int] = {}

    for row in rows:
        existing = session.get(Source, row["id"])
        uploaded_at = _parse_dt(row["uploaded_at"])
        processed_at = _parse_dt(row.get("processed_at"))
        if existing is None:
            session.add(
                Source(
                    id=row["id"],
                    organization_id=row["organization_id"],
                    name=row["name"],
                    original_filename=row.get("original_filename"),
                    file_type=row["file_type"],
                    mime_type=row.get("mime_type"),
                    department=row.get("department"),
                    file_size_bytes=row.get("file_size_bytes"),
                    checksum_sha256=row.get("checksum_sha256"),
                    storage_path=row.get("storage_path"),
                    status=row["status"],
                    error_message=row.get("error_message"),
                    metadata_=row.get("metadata", {}),
                    uploaded_at=uploaded_at,
                    processed_at=processed_at,
                )
            )
        else:
            existing.organization_id = row["organization_id"]
            existing.name = row["name"]
            existing.original_filename = row.get("original_filename")
            existing.file_type = row["file_type"]
            existing.mime_type = row.get("mime_type")
            existing.department = row.get("department")
            existing.file_size_bytes = row.get("file_size_bytes")
            existing.checksum_sha256 = row.get("checksum_sha256")
            existing.storage_path = row.get("storage_path")
            existing.status = row["status"]
            existing.error_message = row.get("error_message")
            existing.metadata_ = row.get("metadata", {})
            if uploaded_at is not None:
                existing.uploaded_at = uploaded_at
            existing.processed_at = processed_at

        session.flush()

        for chunk in row.get("chunks", []):
            existing_chunk = session.scalar(
                select(SourceChunk).where(
                    SourceChunk.source_id == row["id"],
                    SourceChunk.chunk_index == chunk["chunk_index"],
                )
            )
            if existing_chunk is None:
                existing_chunk = SourceChunk(
                    source_id=row["id"],
                    chunk_index=chunk["chunk_index"],
                    content=chunk["content"],
                    page_number=chunk.get("page_number"),
                    metadata_=chunk.get("metadata", {}),
                )
                session.add(existing_chunk)
                session.flush()
            else:
                existing_chunk.content = chunk["content"]
                existing_chunk.page_number = chunk.get("page_number")
                existing_chunk.metadata_ = chunk.get("metadata", {})

            chunk_count += 1
            if chunk["chunk_index"] == 0:
                primary_chunk_by_source[row["id"]] = existing_chunk.id

    return len(rows), chunk_count, primary_chunk_by_source


def _upsert_relationships_and_evidence(
    session: Session,
    rows: list[dict[str, Any]],
    primary_chunk_by_source: dict[str, int],
) -> tuple[int, int]:
    evidence_count = 0

    for row in rows:
        existing = session.get(Relationship, row["id"])
        created_at = _parse_dt(row.get("created_at"))
        confidence = (
            Decimal(str(row["confidence"])) if row.get("confidence") is not None else None
        )
        if existing is None:
            kwargs: dict[str, Any] = {
                "id": row["id"],
                "organization_id": row["organization_id"],
                "source_entity_id": row["source_entity_id"],
                "target_entity_id": row["target_entity_id"],
                "type": row["type"],
                "review_status": row["review_status"],
                "evidence_status": row["evidence_status"],
                "confidence": confidence,
                "metadata_": row.get("metadata", {}),
            }
            if created_at is not None:
                kwargs["created_at"] = created_at
            session.add(Relationship(**kwargs))
        else:
            existing.organization_id = row["organization_id"]
            existing.source_entity_id = row["source_entity_id"]
            existing.target_entity_id = row["target_entity_id"]
            existing.type = row["type"]
            existing.review_status = row["review_status"]
            existing.evidence_status = row["evidence_status"]
            existing.confidence = confidence
            existing.metadata_ = row.get("metadata", {})

        session.flush()

        for ev in row.get("evidence", []):
            existing_ev = session.scalar(
                select(RelationshipEvidence).where(
                    RelationshipEvidence.relationship_id == row["id"],
                    RelationshipEvidence.source_id == ev["source_id"],
                    RelationshipEvidence.evidence_role == ev["evidence_role"],
                )
            )
            chunk_id = (
                primary_chunk_by_source.get(ev["source_id"])
                if ev.get("availability_status") == "available"
                else None
            )
            if existing_ev is None:
                session.add(
                    RelationshipEvidence(
                        relationship_id=row["id"],
                        source_id=ev["source_id"],
                        source_chunk_id=chunk_id,
                        evidence_role=ev["evidence_role"],
                        page_number=ev.get("page_number"),
                        excerpt=ev.get("excerpt"),
                        availability_status=ev["availability_status"],
                        metadata_=ev.get("metadata", {}),
                    )
                )
            else:
                existing_ev.source_chunk_id = chunk_id
                existing_ev.page_number = ev.get("page_number")
                existing_ev.excerpt = ev.get("excerpt")
                existing_ev.availability_status = ev["availability_status"]
                existing_ev.metadata_ = ev.get("metadata", {})
            evidence_count += 1

    return len(rows), evidence_count


def _upsert_events_and_links(
    session: Session,
    rows: list[dict[str, Any]],
) -> tuple[int, int]:
    link_count = 0

    for row in rows:
        existing = session.get(Event, row["id"])
        occurred_at = _parse_dt(row["occurred_at"])
        recorded_at = _parse_dt(row["recorded_at"])
        if existing is None:
            session.add(
                Event(
                    id=row["id"],
                    organization_id=row["organization_id"],
                    type=row["type"],
                    title=row["title"],
                    description=row["description"],
                    occurred_at=occurred_at,
                    recorded_at=recorded_at,
                    department=row.get("department"),
                    source_id=row.get("source_id"),
                    metadata_=row.get("metadata", {}),
                )
            )
        else:
            existing.organization_id = row["organization_id"]
            existing.type = row["type"]
            existing.title = row["title"]
            existing.description = row["description"]
            if occurred_at is not None:
                existing.occurred_at = occurred_at
            if recorded_at is not None:
                existing.recorded_at = recorded_at
            existing.department = row.get("department")
            existing.source_id = row.get("source_id")
            existing.metadata_ = row.get("metadata", {})

        session.flush()

        for link in row.get("entities", []):
            existing_link = session.get(
                EventEntity,
                (row["id"], link["entity_id"]),
            )
            if existing_link is None:
                session.add(
                    EventEntity(
                        event_id=row["id"],
                        entity_id=link["entity_id"],
                        role=link["role"],
                    )
                )
            else:
                existing_link.role = link["role"]
            link_count += 1

    return len(rows), link_count


def _upsert_insights_and_evidence(
    session: Session,
    rows: list[dict[str, Any]],
    primary_chunk_by_source: dict[str, int],
) -> tuple[int, int]:
    evidence_count = 0

    for row in rows:
        existing = session.get(MemoryInsight, row["id"])
        confidence = (
            Decimal(str(row["confidence"])) if row.get("confidence") is not None else None
        )
        if existing is None:
            session.add(
                MemoryInsight(
                    id=row["id"],
                    organization_id=row["organization_id"],
                    type=row["type"],
                    status=row["status"],
                    severity=row["severity"],
                    title=row["title"],
                    description=row["description"],
                    confidence=confidence,
                    metadata_=row.get("metadata", {}),
                )
            )
        else:
            existing.organization_id = row["organization_id"]
            existing.type = row["type"]
            existing.status = row["status"]
            existing.severity = row["severity"]
            existing.title = row["title"]
            existing.description = row["description"]
            existing.confidence = confidence
            existing.metadata_ = row.get("metadata", {})

        session.flush()

        for ev in row.get("evidence", []):
            existing_ev = session.get(
                InsightEvidence,
                (row["id"], ev["source_id"], ev["evidence_role"]),
            )
            chunk_id = primary_chunk_by_source.get(ev["source_id"])
            if existing_ev is None:
                session.add(
                    InsightEvidence(
                        insight_id=row["id"],
                        source_id=ev["source_id"],
                        source_chunk_id=chunk_id,
                        evidence_role=ev["evidence_role"],
                        page_number=ev.get("page_number"),
                        excerpt=ev.get("excerpt"),
                    )
                )
            else:
                existing_ev.source_chunk_id = chunk_id
                existing_ev.page_number = ev.get("page_number")
                existing_ev.excerpt = ev.get("excerpt")
            evidence_count += 1

    return len(rows), evidence_count


def seed_nexora(
    session: Session,
    fixtures_dir: Path = DEFAULT_FIXTURES_DIR,
) -> SeedSummary:
    """Idempotently load Nexora organizational fixtures into the active database session."""
    org_data = _load_json(fixtures_dir / "organization.json")
    entities_data = _load_json(fixtures_dir / "entities.json")
    sources_data = _load_json(fixtures_dir / "sources.json")
    relationships_data = _load_json(fixtures_dir / "relationships.json")
    events_data = _load_json(fixtures_dir / "events.json")
    insights_data = _load_json(fixtures_dir / "insights.json")

    summary = SeedSummary()
    _upsert_organization(session, org_data)
    summary.organizations = 1
    session.flush()

    summary.entities = _upsert_entities(session, entities_data)
    session.flush()

    summary.sources, summary.source_chunks, chunk_map = _upsert_sources_and_chunks(
        session, sources_data
    )
    summary.relationships, summary.relationship_evidence = (
        _upsert_relationships_and_evidence(session, relationships_data, chunk_map)
    )
    summary.events, summary.event_entities = _upsert_events_and_links(
        session, events_data
    )
    summary.memory_insights, summary.insight_evidence = _upsert_insights_and_evidence(
        session, insights_data, chunk_map
    )
    session.flush()
    return summary


def main() -> None:
    """CLI entrypoint for `python -m app.seed`."""
    session_factory = get_session_factory()
    with session_factory() as session:
        with session.begin():
            summary = seed_nexora(session)
    print(f"Seeded Nexora fixtures: {summary}")


if __name__ == "__main__":
    main()
