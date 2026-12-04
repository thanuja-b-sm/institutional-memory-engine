"""Idempotent importer loading the evidence-verified Space Shuttle Safety Case Study into PostgreSQL."""

from dataclasses import dataclass
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import sys

from pypdf import PdfReader
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

SCRIPTS_DIR = Path(__file__).resolve().parent
BACKEND_DIR = SCRIPTS_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from app.core.config import REPO_ROOT  # noqa: E402
from app.core.database import get_session_factory  # noqa: E402
from app.models import (  # noqa: E402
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
from extract_sources import extract_html_text  # noqa: E402

REGISTRY_DIR = REPO_ROOT / "data" / "source_registry"
SOURCES_REGISTRY_PATH = REGISTRY_DIR / "space_shuttle_sources.json"
CASE_STUDY_PATH = REGISTRY_DIR / "space_shuttle_case_study.json"
RAW_SOURCES_DIR = REPO_ROOT / "data" / "raw_sources"
RECEIPTS_PATH = RAW_SOURCES_DIR / "retrieval_receipts.json"


@dataclass
class CaseStudyImportSummary:
    """Record counts imported/verified for the Space Shuttle Safety Case Study."""

    organization_id: str
    sources: int
    source_chunks: int
    entities: int
    relationships: int
    relationship_evidence: int
    events: int
    event_entities: int
    insights: int
    insight_evidence: int


def _parse_utc(ts_str: str | None) -> datetime | None:
    if not ts_str:
        return None
    normalized = ts_str.strip()
    if normalized.endswith("Z"):
        normalized = normalized[:-1] + "+00:00"
    dt = datetime.fromisoformat(normalized)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def verify_chunks_against_raw_sources(
    sources_meta: list[dict[str, object]],
    chunks: list[dict[str, object]],
) -> None:
    """Verify every curated chunk substring appears verbatim inside its official NASA file."""
    missing_raw = [
        str(src["filename"])
        for src in sources_meta
        if not (RAW_SOURCES_DIR / str(src["filename"])).exists()
    ]
    if missing_raw:
        raise FileNotFoundError(
            "Missing downloaded raw NASA source files in data/raw_sources/: "
            + ", ".join(missing_raw)
            + ". Run backend/scripts/fetch_sources.py first."
        )

    html_texts: dict[str, str] = {}
    pdf_pages: dict[str, dict[int, str]] = {}
    for src in sources_meta:
        sid = str(src["id"])
        fpath = RAW_SOURCES_DIR / str(src["filename"])
        if src["file_type"] == "PDF":
            reader = PdfReader(str(fpath))
            pdf_pages[sid] = {
                idx + 1: re.sub(r"\s+", " ", page.extract_text() or "")
                for idx, page in enumerate(reader.pages)
            }
        else:
            html_texts[sid] = re.sub(r"\s+", " ", extract_html_text(fpath))

    for chunk in chunks:
        sid = str(chunk["source_id"])
        sub = str(chunk["verify_substring"])
        if sid in pdf_pages:
            pno = int(chunk.get("pdf_page") or chunk["page_number"])  # type: ignore[arg-type]
            haystack = pdf_pages[sid].get(pno, "")
        else:
            haystack = html_texts.get(sid, "")
        if sub not in haystack:
            raise ValueError(
                f"Evidence verification failed for {sid} chunk {chunk['chunk_index']}: "
                f"substring {sub!r} not found in raw document."
            )
        if chunk.get("verbatim") and re.sub(r"\s+", " ", str(chunk["content"])) not in haystack:
            raise ValueError(f"Full excerpt does not match {sid} chunk {chunk['chunk_index']}.")


def import_case_study(
    db: Session,
    *,
    verify_raw: bool = True,
) -> CaseStudyImportSummary:
    """Idempotently load or update the Space Shuttle Safety Case Study in PostgreSQL."""
    registry = json.loads(SOURCES_REGISTRY_PATH.read_text(encoding="utf-8"))
    dataset = json.loads(CASE_STUDY_PATH.read_text(encoding="utf-8"))

    sources_meta: list[dict[str, object]] = registry["sources"]
    chunks_data: list[dict[str, object]] = dataset["chunks"]

    if verify_raw:
        verify_chunks_against_raw_sources(sources_meta, chunks_data)

    receipts: dict[str, dict[str, object]] = {}
    if RECEIPTS_PATH.exists():
        receipts = json.loads(RECEIPTS_PATH.read_text(encoding="utf-8"))

    ws = registry["workspace"]
    org_id = str(ws["id"])

    org = db.get(Organization, org_id)
    if org is None:
        org = Organization(
            id=org_id,
            name=str(ws["name"]),
            slug=str(ws["slug"]),
            description=str(ws["description"]),
            disclaimer=str(ws["disclaimer"]),
            metadata_={"region": str(ws["region"]), "isEmpty": False},
        )
        db.add(org)
    else:
        org.name = str(ws["name"])
        org.slug = str(ws["slug"])
        org.description = str(ws["description"])
        org.disclaimer = str(ws["disclaimer"])
        org.metadata_ = {"region": str(ws["region"]), "isEmpty": False}
    db.flush()

    # Track entity links per source for SourceSchema extractedEntities metadata
    entity_lookup = {str(e["id"]): e for e in dataset["entities"]}

    for src_item in sources_meta:
        sid = str(src_item["id"])
        receipt = receipts.get(sid, {})
        retrieved_at = _parse_utc(receipt.get("retrieved_at"))  # type: ignore[arg-type]
        file_size = receipt.get("file_size_bytes")
        sha256 = receipt.get("checksum_sha256")
        uploaded_ts = retrieved_at or datetime(2026, 1, 1, tzinfo=timezone.utc)

        source = db.get(Source, sid)
        meta = {
            "code": str(src_item["code"]),
            "sourceRole": str(src_item["source_role"]),
            "uploadedBy": "Public Record Ingestion",
            "extractionSummary": str(src_item["citation_text"]),
            "extractedEntities": [],
            "proposedRelationships": [],
        }
        if src_item["file_type"] == "PDF":
            meta["pageCount"] = 248

        if source is None:
            source = Source(
                id=sid,
                organization_id=org_id,
                name=str(src_item["title"]),
                original_filename=str(src_item["filename"]),
                file_type=str(src_item["file_type"]),
                mime_type=str(src_item["mime_type"]),
                department=str(src_item["department"]),
                file_size_bytes=int(file_size) if file_size is not None else None,
                checksum_sha256=str(sha256) if sha256 else None,
                storage_path=f"data/raw_sources/{src_item['filename']}",
                source_url=str(src_item["official_url"]),
                publisher=str(src_item["publisher"]),
                publication_date=(
                    str(src_item["publication_date"])
                    if src_item.get("publication_date") is not None
                    else None
                ),
                citation_text=str(src_item["citation_text"]),
                retrieved_at=retrieved_at,
                status="completed",
                metadata_=meta,
                uploaded_at=uploaded_ts,
                processed_at=uploaded_ts,
            )
            db.add(source)
        else:
            source.organization_id = org_id
            source.name = str(src_item["title"])
            source.original_filename = str(src_item["filename"])
            source.file_type = str(src_item["file_type"])
            source.mime_type = str(src_item["mime_type"])
            source.department = str(src_item["department"])
            if file_size is not None:
                source.file_size_bytes = int(file_size)
            if sha256:
                source.checksum_sha256 = str(sha256)
            source.storage_path = f"data/raw_sources/{src_item['filename']}"
            source.source_url = str(src_item["official_url"])
            source.publisher = str(src_item["publisher"])
            source.publication_date = (
                str(src_item["publication_date"])
                if src_item.get("publication_date") is not None
                else None
            )
            source.citation_text = str(src_item["citation_text"])
            if retrieved_at is not None:
                source.retrieved_at = retrieved_at
            source.status = "completed"
            source.metadata_ = meta
            source.processed_at = uploaded_ts
    db.flush()

    # Upsert SourceChunks in-place preserving stable SourceChunk.id
    chunk_by_key: dict[tuple[str, int], SourceChunk] = {}
    for ch_item in chunks_data:
        sid = str(ch_item["source_id"])
        cidx = int(ch_item["chunk_index"])  # type: ignore[arg-type]
        existing_chunk = db.scalar(
            select(SourceChunk).where(
                SourceChunk.source_id == sid,
                SourceChunk.chunk_index == cidx,
            )
        )
        metadata = {}
        if ch_item.get("pdf_page") is not None:
            metadata["pdfPage"] = ch_item["pdf_page"]
        if ch_item.get("verbatim"):
            metadata["verbatim"] = True
        if existing_chunk is None:
            existing_chunk = SourceChunk(
                source_id=sid,
                chunk_index=cidx,
                content=str(ch_item["content"]),
                page_number=ch_item.get("page_number"),  # type: ignore[arg-type]
                chapter_section=str(ch_item["chapter_section"]),
                heading=str(ch_item["heading"]),
                metadata_=metadata,
            )
            db.add(existing_chunk)
            db.flush()
        else:
            existing_chunk.content = str(ch_item["content"])
            existing_chunk.page_number = ch_item.get("page_number")  # type: ignore[arg-type]
            existing_chunk.chapter_section = str(ch_item["chapter_section"])
            existing_chunk.heading = str(ch_item["heading"])
            existing_chunk.metadata_ = metadata
            db.flush()
        chunk_by_key[(sid, cidx)] = existing_chunk

    # Upsert Entities
    for ent_item in dataset["entities"]:
        eid = str(ent_item["id"])
        ent = db.get(Entity, eid)
        if ent is None:
            db.add(
                Entity(
                    id=eid,
                    organization_id=org_id,
                    type=str(ent_item["type"]),
                    name=str(ent_item["name"]),
                    code=str(ent_item["code"]),
                    description=str(ent_item["description"]),
                    department=str(ent_item["department"]),
                    layout_hint=ent_item.get("layout_hint"),
                    metadata_=dict(ent_item.get("metadata") or {}),
                )
            )
        else:
            ent.organization_id = org_id
            ent.type = str(ent_item["type"])
            ent.name = str(ent_item["name"])
            ent.code = str(ent_item["code"])
            ent.description = str(ent_item["description"])
            ent.department = str(ent_item["department"])
            ent.layout_hint = ent_item.get("layout_hint")
            ent.metadata_ = dict(ent_item.get("metadata") or {})
    db.flush()

    # Upsert Relationships & link RelationshipEvidence strictly via source_chunk_id
    rel_ev_count = 0
    for rel_item in dataset["relationships"]:
        rid = str(rel_item["id"])
        rel = db.get(Relationship, rid)
        rel_meta = {
            "label": str(rel_item["label"]),
            "description": str(rel_item["description"]),
        }
        if rel is None:
            rel = Relationship(
                id=rid,
                organization_id=org_id,
                source_entity_id=str(rel_item["source_entity_id"]),
                target_entity_id=str(rel_item["target_entity_id"]),
                type=str(rel_item["type"]),
                review_status="proposed",
                evidence_status="supported",
                confidence=None,
                metadata_=rel_meta,
            )
            db.add(rel)
            db.flush()
        else:
            rel.organization_id = org_id
            rel.source_entity_id = str(rel_item["source_entity_id"])
            rel.target_entity_id = str(rel_item["target_entity_id"])
            rel.type = str(rel_item["type"])
            rel.evidence_status = "supported"
            rel.confidence = None
            rel.metadata_ = rel_meta
            db.flush()

        sid = str(rel_item["source_id"])
        cidx = int(rel_item["chunk_index"])
        role = str(rel_item["evidence_role"])
        classification = str(rel_item["evidence_classification"])
        chunk = chunk_by_key[(sid, cidx)]

        existing_ev = db.scalar(
            select(RelationshipEvidence).where(
                RelationshipEvidence.relationship_id == rid,
                RelationshipEvidence.source_id == sid,
                RelationshipEvidence.evidence_role == role,
            )
        )
        if existing_ev is None:
            db.add(
                RelationshipEvidence(
                    relationship_id=rid,
                    source_id=sid,
                    source_chunk_id=chunk.id,
                    evidence_role=role,
                    page_number=None,
                    excerpt=None,
                    availability_status="available",
                    evidence_classification=classification,
                    metadata_={},
                )
            )
        else:
            existing_ev.source_chunk_id = chunk.id
            existing_ev.page_number = None
            existing_ev.excerpt = None
            existing_ev.availability_status = "available"
            existing_ev.evidence_classification = classification
        rel_ev_count += 1
    db.flush()

    # Upsert Timeline Events & EventEntities
    ev_entity_count = 0
    for evt_item in dataset["events"]:
        ev_id = str(evt_item["id"])
        occurred_dt = _parse_utc(str(evt_item["occurred_at"]))
        assert occurred_dt is not None
        ev_meta: dict[str, object] = {
            "displayDate": str(evt_item["display_date"]),
            "displayTime": str(evt_item["display_time"]),
            "evidenceCode": str(evt_item["evidence_code"]),
        }
        if evt_item.get("assumption_shift"):
            ev_meta["assumptionShift"] = evt_item["assumption_shift"]

        evt = db.get(Event, ev_id)
        if evt is None:
            db.add(
                Event(
                    id=ev_id,
                    organization_id=org_id,
                    type=str(evt_item["type"]),
                    title=str(evt_item["title"]),
                    description=str(evt_item["description"]),
                    occurred_at=occurred_dt,
                    recorded_at=occurred_dt,
                    department=str(evt_item["department"]),
                    source_id=str(evt_item["source_id"]),
                    metadata_=ev_meta,
                )
            )
        else:
            evt.organization_id = org_id
            evt.type = str(evt_item["type"])
            evt.title = str(evt_item["title"])
            evt.description = str(evt_item["description"])
            evt.occurred_at = occurred_dt
            evt.department = str(evt_item["department"])
            evt.source_id = str(evt_item["source_id"])
            evt.metadata_ = ev_meta
        db.flush()

        db.execute(delete(EventEntity).where(EventEntity.event_id == ev_id))
        primary_eid = str(evt_item["primary_entity_id"])
        if primary_eid in entity_lookup:
            db.add(EventEntity(event_id=ev_id, entity_id=primary_eid, role="primary"))
            ev_entity_count += 1
        for rel_eid in evt_item.get("related_entity_ids", []):
            if str(rel_eid) != primary_eid and str(rel_eid) in entity_lookup:
                db.add(
                    EventEntity(event_id=ev_id, entity_id=str(rel_eid), role="related")
                )
                ev_entity_count += 1
    db.flush()

    # Upsert Insights (preserving existing human review status & reviewed_at in PostgreSQL!)
    insight_ev_count = 0
    for ins_item in dataset["insights"]:
        ins_id = str(ins_item["id"])
        ins = db.get(MemoryInsight, ins_id)
        existing_meta = dict(ins.metadata_ or {}) if ins is not None else {}

        ins_meta: dict[str, object] = {
            "code": str(ins_item["code"]),
            "department": str(ins_item["department"]),
            "detectedAt": "Public Record Synthesis",
            "reasoning": str(ins_item["reasoning"]),
            "relatedDecisionId": str(ins_item["related_decision_id"]),
            "affectedEntityIds": list(ins_item["affected_entity_ids"]),
            "originalAssumption": dict(ins_item["original_assumption"]),
            "newEvidence": dict(ins_item["new_evidence"]),
        }
        if "reviewedBy" in existing_meta:
            ins_meta["reviewedBy"] = existing_meta["reviewedBy"]

        if ins is None:
            db.add(
                MemoryInsight(
                    id=ins_id,
                    organization_id=org_id,
                    type=str(ins_item["category"]),
                    evidence_classification="analyst_synthesis",
                    status=str(ins_item["status"]),
                    severity=str(ins_item["severity"]),
                    title=str(ins_item["title"]),
                    description=str(ins_item["summary"]),
                    confidence=None,
                    metadata_=ins_meta,
                )
            )
        else:
            ins.organization_id = org_id
            ins.type = str(ins_item["category"])
            ins.evidence_classification = "analyst_synthesis"
            ins.severity = str(ins_item["severity"])
            ins.title = str(ins_item["title"])
            ins.description = str(ins_item["summary"])
            ins.confidence = None
            ins.metadata_ = ins_meta
        db.flush()

        db.execute(delete(InsightEvidence).where(InsightEvidence.insight_id == ins_id))
        db.flush()
        for ev_item in ins_item["evidence"]:
            sid = str(ev_item["source_id"])
            cidx = int(ev_item["chunk_index"])
            chunk = chunk_by_key[(sid, cidx)]
            db.add(
                InsightEvidence(
                    insight_id=ins_id,
                    source_id=sid,
                    source_chunk_id=chunk.id,
                    evidence_role=str(ev_item["evidence_role"]),
                    page_number=None,
                    excerpt=None,
                    evidence_classification=str(ev_item["evidence_classification"]),
                )
            )
            insight_ev_count += 1

    db.commit()

    return CaseStudyImportSummary(
        organization_id=org_id,
        sources=len(sources_meta),
        source_chunks=len(chunks_data),
        entities=len(dataset["entities"]),
        relationships=len(dataset["relationships"]),
        relationship_evidence=rel_ev_count,
        events=len(dataset["events"]),
        event_entities=ev_entity_count,
        insights=len(dataset["insights"]),
        insight_evidence=insight_ev_count,
    )


if __name__ == "__main__":
    verify_flag = "--skip-raw-verify" not in sys.argv[1:]
    factory = get_session_factory()
    with factory() as session:
        summary = import_case_study(session, verify_raw=verify_flag)
        print(summary)
