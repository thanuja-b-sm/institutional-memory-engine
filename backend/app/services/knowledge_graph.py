"""On-demand Organizational Knowledge Map builder combining IME records and curated edges."""

from collections import defaultdict
from datetime import timezone
import re

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.models import (
    Decision,
    DecisionCitation,
    DecisionReview,
    DecisionVersion,
    Entity,
    Incident,
    IncidentReassessment,
    InsightEvidence,
    KnowledgeEdge,
    MemoryInsight,
    Source,
    SourceChunk,
)
from app.schemas.knowledge_map import (
    KnowledgeEdgeEvidenceSchema,
    KnowledgeEdgeSchema,
    KnowledgeGraphResponse,
    KnowledgeNodeKind,
    KnowledgeNodeSchema,
)
from app.services.auth_service import AuthContext
from app.services.knowledge_review import serialize_edges, verify_node_exists
from app.services.memory_repository import passage_locator, require_organization

DEFAULT_NODE_LIMIT = 60
MAX_NODE_LIMIT = 120

_RECORD_CODE_RE = re.compile(r"\b([A-Z]{2,6}(?:-[A-Z0-9]{1,8})+)\b")
_YEAR_HINT_RE = re.compile(r"\b(20\d{2})\b|(?:NCR|ENV|CAPA|DEC|PO|DT|WW|UT)-(\d{2})-", re.IGNORECASE)


def _node_key(kind: str, record_id: str) -> str:
    return f"{kind}:{record_id}"


def _extract_year_hint(*texts: str | None) -> str | None:
    for txt in texts:
        if not txt:
            continue
        m = _YEAR_HINT_RE.search(txt)
        if m:
            if m.group(1):
                return f"{m.group(1)}-01-01T00:00:00+00:00"
            if m.group(2):
                yr = int(m.group(2))
                if 20 <= yr <= 35:
                    return f"20{yr:02d}-01-01T00:00:00+00:00"
    return None


def _extract_codes(*texts: str | None) -> set[str]:
    codes: set[str] = set()
    for txt in texts:
        if not txt:
            continue
        for match in _RECORD_CODE_RE.findall(txt):
            if match.startswith(("ISO-", "UTF-")):
                continue
            codes.add(match)
    return codes


def _canonical_edge(
    *,
    edge_id: str,
    source_kind: KnowledgeNodeKind,
    source_id: str,
    target_kind: KnowledgeNodeKind,
    target_id: str,
    relationship_type: str,
    epistemic_category: str = "observed_fact",
    rationale: str | None = None,
    evidence: list[KnowledgeEdgeEvidenceSchema] | None = None,
) -> KnowledgeEdgeSchema:
    return KnowledgeEdgeSchema(
        id=edge_id,
        source_key=_node_key(source_kind, source_id),
        source_kind=source_kind,
        source_id=source_id,
        target_key=_node_key(target_kind, target_id),
        target_kind=target_kind,
        target_id=target_id,
        relationship_type=relationship_type,
        epistemic_category=epistemic_category,
        review_status="approved",
        hypothesis_status=None,
        confidence=None,
        rationale=rationale,
        origin="system",
        evidence=evidence or [],
    )


def _load_nodes_by_keys(db: Session, org_id: str, keys: set[tuple[str, str]]) -> dict[str, KnowledgeNodeSchema]:
    """Hydrate KnowledgeNodeSchema objects for referenced IME records and concept entities."""
    by_kind: dict[str, list[str]] = {}
    for kind, record_id in keys:
        by_kind.setdefault(kind, []).append(record_id)

    nodes: dict[str, KnowledgeNodeSchema] = {}
    loaded_entity_fallback_ids: set[str] = set()

    if inc_ids := by_kind.get("incident"):
        found_inc_ids: set[str] = set()
        for row in db.scalars(select(Incident).where(Incident.organization_id == org_id, Incident.id.in_(inc_ids))):
            found_inc_ids.add(row.id)
            k = _node_key("incident", row.id)
            nodes[k] = KnowledgeNodeSchema(
                key=k,
                kind="incident",
                id=row.id,
                label=row.title,
                subtitle="Incident",
                description=row.description,
                epistemic_category="observed_fact",
                status="logged",
                occurred_at=row.occurred_at.astimezone(timezone.utc).isoformat(),
                metadata={"identifiers": row.identifiers or []},
            )
        missing_inc = [rid for rid in inc_ids if rid not in found_inc_ids]
        if missing_inc:
            for row in db.scalars(
                select(Entity).where(Entity.organization_id == org_id, Entity.type == "incident", Entity.id.in_(missing_inc))
            ):
                loaded_entity_fallback_ids.add(row.id)
                k = _node_key("incident", row.id)
                meta = row.metadata_ or {}
                nodes[k] = KnowledgeNodeSchema(
                    key=k,
                    kind="incident",
                    id=row.id,
                    label=row.name,
                    subtitle="Candidate incident",
                    description=row.description,
                    epistemic_category=meta.get("epistemicCategory") or "observed_fact",
                    status=meta.get("reviewStatus") or "pending_review",
                    occurred_at=meta.get("occurredAt") or _extract_year_hint(row.name, row.description),
                    department=row.department,
                    metadata=meta,
                )

    if dec_ids := by_kind.get("decision"):
        found_dec_ids: set[str] = set()
        rows = db.execute(
            select(Decision, DecisionVersion)
            .outerjoin(DecisionVersion, DecisionVersion.id == Decision.active_version_id)
            .where(Decision.organization_id == org_id, Decision.id.in_(dec_ids))
        ).all()
        for dec, ver in rows:
            found_dec_ids.add(dec.id)
            fields = (ver.fields if ver else None) or {}
            if not fields:
                open_rev = db.scalar(
                    select(DecisionReview).where(
                        DecisionReview.decision_id == dec.id, DecisionReview.closed_at.is_(None)
                    )
                )
                fields = (open_rev.draft if open_rev else None) or {}
            k = _node_key("decision", dec.id)
            status = dec.terminal_status or ("active" if dec.active_version_id else "draft")
            eff = fields.get("effective_date")
            nodes[k] = KnowledgeNodeSchema(
                key=k,
                kind="decision",
                id=dec.id,
                label=str(fields.get("title") or dec.id),
                subtitle=f"Decision · v{ver.number}" if ver else "Decision · Draft",
                description=fields.get("rationale") or fields.get("scope") or None,
                epistemic_category="confirmed_explanation" if ver else "hypothesis",
                status=status,
                occurred_at=f"{eff}T00:00:00+00:00" if eff else None,
                department=fields.get("department") or None,
                metadata={
                    "owner": fields.get("owner") or "",
                    "expectedOutcome": fields.get("expected_outcome") or "",
                    "observedOutcome": fields.get("observed_outcome") or "",
                    "activeVersionId": dec.active_version_id,
                },
            )
        missing_dec = [rid for rid in dec_ids if rid not in found_dec_ids]
        if missing_dec:
            for row in db.scalars(
                select(Entity).where(Entity.organization_id == org_id, Entity.type == "decision", Entity.id.in_(missing_dec))
            ):
                loaded_entity_fallback_ids.add(row.id)
                k = _node_key("decision", row.id)
                meta = row.metadata_ or {}
                nodes[k] = KnowledgeNodeSchema(
                    key=k,
                    kind="decision",
                    id=row.id,
                    label=row.name,
                    subtitle="Candidate decision",
                    description=row.description,
                    epistemic_category=meta.get("epistemicCategory") or "observed_fact",
                    status=meta.get("reviewStatus") or "pending_review",
                    occurred_at=meta.get("occurredAt") or _extract_year_hint(row.name, row.description),
                    department=row.department,
                    metadata=meta,
                )

    if fnd_ids := by_kind.get("finding"):
        fnd_rows = db.scalars(
            select(MemoryInsight).where(MemoryInsight.organization_id == org_id, MemoryInsight.id.in_(fnd_ids))
        ).all()
        fnd_ev_rows = db.execute(
            select(InsightEvidence.insight_id, Source.id, Source.name, SourceChunk.id, SourceChunk.page_number, SourceChunk.content)
            .join(Source, Source.id == InsightEvidence.source_id)
            .outerjoin(SourceChunk, SourceChunk.id == InsightEvidence.source_chunk_id)
            .where(InsightEvidence.organization_id == org_id, InsightEvidence.insight_id.in_(fnd_ids))
        ).all()
        ev_by_finding: dict[str, list[dict]] = defaultdict(list)
        src_name_by_finding: dict[str, str] = {}
        for ins_id, src_id, src_name, chunk_id, page_num, chunk_content in fnd_ev_rows:
            src_name_by_finding.setdefault(ins_id, src_name)
            ev_by_finding[ins_id].append({
                "sourceId": src_id,
                "documentTitle": src_name,
                "sourceChunkId": chunk_id,
                "pageNumber": page_num,
                "excerpt": (chunk_content or "")[:240],
            })
        for row in fnd_rows:
            k = _node_key("finding", row.id)
            ep = (
                "observed_fact"
                if row.evidence_classification in {"documented_fact", "documented_implementation"}
                else "confirmed_explanation"
                if row.status == "reviewed" and row.evidence_classification == "investigation_finding"
                else "hypothesis"
            )
            meta = dict(row.metadata_ or {})
            src_name = src_name_by_finding.get(row.id)
            if src_name:
                meta["sourceTitle"] = src_name
            meta["evidenceRefs"] = ev_by_finding.get(row.id, [])
            occurred = _extract_year_hint(src_name, row.title, row.description) or (
                meta.get("detectedAt") if isinstance(meta.get("detectedAt"), str) else None
            )
            nodes[k] = KnowledgeNodeSchema(
                key=k,
                kind="finding",
                id=row.id,
                label=row.title,
                subtitle=f"Finding · {row.evidence_classification.replace('_', ' ')}",
                description=row.description,
                epistemic_category=ep,
                status=row.status,
                occurred_at=occurred,
                department=meta.get("department"),
                metadata=meta,
            )

    if src_ids := by_kind.get("source"):
        for row in db.scalars(select(Source).where(Source.organization_id == org_id, Source.id.in_(src_ids))):
            k = _node_key("source", row.id)
            nodes[k] = KnowledgeNodeSchema(
                key=k,
                kind="source",
                id=row.id,
                label=row.name,
                subtitle=f"Source · {row.file_type}",
                description=row.citation_text or row.original_filename,
                epistemic_category="observed_fact",
                status=row.status,
                occurred_at=row.publication_date or _extract_year_hint(row.name),
                department=row.department,
            )

    if pas_ids := by_kind.get("passage"):
        int_ids = []
        for raw in pas_ids:
            try:
                int_ids.append(int(raw))
            except ValueError:
                continue
        if int_ids:
            rows = db.execute(
                select(SourceChunk, Source)
                .join(Source, Source.id == SourceChunk.source_id)
                .where(Source.organization_id == org_id, SourceChunk.id.in_(int_ids))
            ).all()
            for chunk, src in rows:
                k = _node_key("passage", str(chunk.id))
                locator = passage_locator(chunk)
                loc_str = (
                    f"{locator.kind} {locator.start}"
                    if locator and locator.start == locator.end
                    else f"{locator.kind} {locator.start}-{locator.end}"
                    if locator
                    else f"passage #{chunk.chunk_index + 1}"
                )
                nodes[k] = KnowledgeNodeSchema(
                    key=k,
                    kind="passage",
                    id=str(chunk.id),
                    label=f"{src.name} ({loc_str})",
                    subtitle="Evidence passage",
                    description=chunk.content[:320],
                    epistemic_category="observed_fact",
                    status="verified",
                    department=src.department,
                    metadata={"sourceId": src.id, "pageNumber": chunk.page_number},
                )

    if ras_ids := by_kind.get("reassessment"):
        for row in db.scalars(
            select(IncidentReassessment).where(
                IncidentReassessment.organization_id == org_id, IncidentReassessment.id.in_(ras_ids)
            )
        ):
            k = _node_key("reassessment", row.id)
            nodes[k] = KnowledgeNodeSchema(
                key=k,
                kind="reassessment",
                id=row.id,
                label=row.new_explanation[:120],
                subtitle=f"Reassessment · {row.approved_by_name}",
                description=f"{row.new_explanation}\nRationale: {row.rationale}",
                epistemic_category=row.epistemic_category,
                status=row.assessment_status,
                occurred_at=row.approved_at.astimezone(timezone.utc).isoformat(),
                metadata={"incidentId": row.incident_id, "previousExplanation": row.previous_explanation},
            )

    concept_ids = []
    for c_kind in ("cause_hypothesis", "department", "responsibility", "action", "outcome"):
        concept_ids.extend(by_kind.get(c_kind, []))
    if concept_ids:
        for row in db.scalars(
            select(Entity).where(Entity.organization_id == org_id, Entity.id.in_(concept_ids))
        ):
            if row.id in loaded_entity_fallback_ids:
                continue
            k = _node_key(row.type, row.id)
            meta = row.metadata_ or {}
            ep = meta.get("epistemicCategory") or (
                "hypothesis" if row.type == "cause_hypothesis" else "observed_fact"
            )
            st = meta.get("assessmentStatus") or (
                "under_investigation" if row.type == "cause_hypothesis" else "active"
            )
            nodes[k] = KnowledgeNodeSchema(
                key=k,
                kind=row.type,
                id=row.id,
                label=row.name,
                subtitle=NODE_KIND_TITLE(row.type),
                description=row.description,
                epistemic_category=ep,
                status=st,
                occurred_at=meta.get("occurredAt") or _extract_year_hint(row.name, row.description),
                department=row.department,
                metadata=meta,
            )

    return nodes


def NODE_KIND_TITLE(kind: str) -> str:
    return kind.replace("_", " ").title()


def _collect_canonical_edges_for_seeds(
    db: Session,
    org_id: str,
    seed_keys: set[tuple[str, str]],
    *,
    include_passages: bool = False,
) -> list[KnowledgeEdgeSchema]:
    """Project existing IME record relationships dynamically without duplicating rows."""
    edges: list[KnowledgeEdgeSchema] = []
    seen_ids: set[str] = set()

    def add_edge(edge: KnowledgeEdgeSchema) -> None:
        if edge.id not in seen_ids:
            seen_ids.add(edge.id)
            edges.append(edge)

    inc_ids = {rid for kind, rid in seed_keys if kind == "incident"}
    dec_ids = {rid for kind, rid in seed_keys if kind == "decision"}
    fnd_ids = {rid for kind, rid in seed_keys if kind == "finding"}
    pas_ids = {int(rid) for kind, rid in seed_keys if kind == "passage" and rid.isdigit()}
    src_ids = {rid for kind, rid in seed_keys if kind == "source"}

    # Incident <-> Decision (from DecisionReview.incident_id)
    if inc_ids or dec_ids:
        rev_rows = db.execute(
            select(DecisionReview.incident_id, DecisionReview.decision_id)
            .where(
                DecisionReview.organization_id == org_id,
                DecisionReview.incident_id.is_not(None),
                or_(
                    DecisionReview.incident_id.in_(inc_ids) if inc_ids else False,
                    DecisionReview.decision_id.in_(dec_ids) if dec_ids else False,
                ),
            )
            .distinct()
        ).all()
        for inc_id, dec_id in rev_rows:
            add_edge(
                _canonical_edge(
                    edge_id=f"sys-inc-dec:{inc_id}:{dec_id}",
                    source_kind="incident",
                    source_id=inc_id,
                    target_kind="decision",
                    target_id=dec_id,
                    relationship_type="ADDRESSED_BY",
                    epistemic_category="observed_fact",
                    rationale="Linked decision review record.",
                )
            )

    # Incident -> Source (or Passage when include_passages=True)
    if inc_ids or pas_ids or src_ids:
        cit_rows = db.execute(
            select(DecisionCitation.incident_id, SourceChunk, Source)
            .join(Source, Source.id == DecisionCitation.source_id)
            .join(SourceChunk, SourceChunk.id == DecisionCitation.passage_id)
            .where(
                DecisionCitation.organization_id == org_id,
                DecisionCitation.incident_id.is_not(None),
                or_(
                    DecisionCitation.incident_id.in_(inc_ids) if inc_ids else False,
                    DecisionCitation.passage_id.in_(pas_ids) if pas_ids else False,
                    DecisionCitation.source_id.in_(src_ids) if src_ids else False,
                ),
            )
        ).all()
        grouped_inc_src: dict[tuple[str, str], list[KnowledgeEdgeEvidenceSchema]] = defaultdict(list)
        for inc_id, chunk, src in cit_rows:
            ev = KnowledgeEdgeEvidenceSchema(
                id=chunk.id,
                evidence_role="supports",
                source_id=src.id,
                source_chunk_id=chunk.id,
                incident_id=inc_id,
                quote=chunk.content[:240],
                document_title=src.name,
                locator=passage_locator(chunk),
                page_number=chunk.page_number,
            )
            if include_passages:
                add_edge(
                    _canonical_edge(
                        edge_id=f"sys-inc-pas:{inc_id}:{chunk.id}",
                        source_kind="incident",
                        source_id=inc_id,
                        target_kind="passage",
                        target_id=str(chunk.id),
                        relationship_type="SUPPORTED_BY",
                        epistemic_category="observed_fact",
                        rationale="Direct incident evidence citation.",
                        evidence=[ev],
                    )
                )
            else:
                grouped_inc_src[(inc_id, src.id)].append(ev)
        for (inc_id, src_id), ev_list in grouped_inc_src.items():
            add_edge(
                _canonical_edge(
                    edge_id=f"sys-inc-src:{inc_id}:{src_id}",
                    source_kind="incident",
                    source_id=inc_id,
                    target_kind="source",
                    target_id=src_id,
                    relationship_type="SUPPORTED_BY",
                    epistemic_category="observed_fact",
                    rationale=f"Direct incident evidence ({len(ev_list)} cited passage(s)).",
                    evidence=ev_list,
                )
            )

    # Decision -> Source (or Passage when include_passages=True)
    if dec_ids or pas_ids or src_ids:
        ver_rows = db.execute(
            select(Decision.id, SourceChunk, Source, Decision.active_version_id)
            .join(DecisionCitation, DecisionCitation.version_id == Decision.active_version_id)
            .join(Source, Source.id == DecisionCitation.source_id)
            .join(SourceChunk, SourceChunk.id == DecisionCitation.passage_id)
            .where(
                Decision.organization_id == org_id,
                or_(
                    Decision.id.in_(dec_ids) if dec_ids else False,
                    DecisionCitation.passage_id.in_(pas_ids) if pas_ids else False,
                    DecisionCitation.source_id.in_(src_ids) if src_ids else False,
                ),
            )
        ).all()
        grouped_dec_src: dict[tuple[str, str], list[KnowledgeEdgeEvidenceSchema]] = defaultdict(list)
        for dec_id, chunk, src, ver_id in ver_rows:
            ev = KnowledgeEdgeEvidenceSchema(
                id=chunk.id,
                evidence_role="supports",
                source_id=src.id,
                source_chunk_id=chunk.id,
                decision_version_id=ver_id,
                quote=chunk.content[:240],
                document_title=src.name,
                locator=passage_locator(chunk),
                page_number=chunk.page_number,
            )
            if include_passages:
                add_edge(
                    _canonical_edge(
                        edge_id=f"sys-dec-pas:{dec_id}:{chunk.id}",
                        source_kind="decision",
                        source_id=dec_id,
                        target_kind="passage",
                        target_id=str(chunk.id),
                        relationship_type="JUSTIFIED_BY",
                        epistemic_category="observed_fact",
                        rationale="Active decision version citation.",
                        evidence=[ev],
                    )
                )
            else:
                grouped_dec_src[(dec_id, src.id)].append(ev)
        for (dec_id, src_id), ev_list in grouped_dec_src.items():
            add_edge(
                _canonical_edge(
                    edge_id=f"sys-dec-src:{dec_id}:{src_id}",
                    source_kind="decision",
                    source_id=dec_id,
                    target_kind="source",
                    target_id=src_id,
                    relationship_type="JUSTIFIED_BY",
                    epistemic_category="observed_fact",
                    rationale=f"Decision evidence ({len(ev_list)} cited passage(s)).",
                    evidence=ev_list,
                )
            )

    # Finding (MemoryInsight) -> Source (rolled up by default with passage provenance inside evidence!)
    if fnd_ids or pas_ids or src_ids:
        ins_rows = db.execute(
            select(InsightEvidence, Source, SourceChunk)
            .join(Source, Source.id == InsightEvidence.source_id)
            .outerjoin(SourceChunk, SourceChunk.id == InsightEvidence.source_chunk_id)
            .where(
                InsightEvidence.organization_id == org_id,
                or_(
                    InsightEvidence.insight_id.in_(fnd_ids) if fnd_ids else False,
                    InsightEvidence.source_chunk_id.in_(pas_ids) if pas_ids else False,
                    InsightEvidence.source_id.in_(src_ids) if src_ids else False,
                ),
            )
        ).all()
        grouped_fnd_src: dict[tuple[str, str, str], list[KnowledgeEdgeEvidenceSchema]] = defaultdict(list)
        for ev_row, src, chunk in ins_rows:
            ev = KnowledgeEdgeEvidenceSchema(
                id=ev_row.id,
                evidence_role=ev_row.evidence_role,
                source_id=src.id,
                source_chunk_id=chunk.id if chunk else None,
                quote=(ev_row.excerpt or (chunk.content[:240] if chunk else None)),
                document_title=src.name,
                locator=passage_locator(chunk) if chunk else None,
                page_number=chunk.page_number if chunk else ev_row.page_number,
            )
            if include_passages and chunk is not None:
                rel = "CONTRADICTED_BY" if ev_row.evidence_role == "challenges" else "SUPPORTED_BY"
                add_edge(
                    _canonical_edge(
                        edge_id=f"sys-fnd-passage:{ev_row.insight_id}:{chunk.id}:{ev_row.evidence_role}",
                        source_kind="finding",
                        source_id=ev_row.insight_id,
                        target_kind="passage",
                        target_id=str(chunk.id),
                        relationship_type=rel,
                        epistemic_category="observed_fact",
                        rationale=f"Finding evidence link ({ev_row.evidence_role}).",
                        evidence=[ev],
                    )
                )
            else:
                grouped_fnd_src[(ev_row.insight_id, src.id, ev_row.evidence_role)].append(ev)
        for (ins_id, src_id, role), ev_list in grouped_fnd_src.items():
            rel = "CONTRADICTED_BY" if role == "challenges" else "SUPPORTED_BY"
            add_edge(
                _canonical_edge(
                    edge_id=f"sys-fnd-src:{ins_id}:{src_id}:{role}",
                    source_kind="finding",
                    source_id=ins_id,
                    target_kind="source",
                    target_id=src_id,
                    relationship_type=rel,
                    epistemic_category="observed_fact",
                    rationale=f"Supported by {len(ev_list)} cited passage(s) in {ev_list[0].document_title}.",
                    evidence=ev_list,
                )
            )

    # Passage -> Source only when passages are explicitly included
    if include_passages and (pas_ids or src_ids):
        ps_rows = db.execute(
            select(SourceChunk.id, SourceChunk.source_id)
            .join(Source, Source.id == SourceChunk.source_id)
            .where(
                Source.organization_id == org_id,
                or_(
                    SourceChunk.id.in_(pas_ids) if pas_ids else False,
                    SourceChunk.source_id.in_(src_ids) if src_ids else False,
                ),
            )
            .limit(40)
        ).all()
        for chunk_id, source_id in ps_rows:
            add_edge(
                _canonical_edge(
                    edge_id=f"sys-pas-src:{chunk_id}:{source_id}",
                    source_kind="passage",
                    source_id=str(chunk_id),
                    target_kind="source",
                    target_id=source_id,
                    relationship_type="RELATED_TO",
                    epistemic_category="observed_fact",
                    rationale="Passage belongs to source document.",
                )
            )

    # IncidentReassessment -> Incident
    ras_ids = {rid for kind, rid in seed_keys if kind == "reassessment"}
    if inc_ids or ras_ids:
        ras_rows = db.scalars(
            select(IncidentReassessment).where(
                IncidentReassessment.organization_id == org_id,
                or_(
                    IncidentReassessment.incident_id.in_(inc_ids) if inc_ids else False,
                    IncidentReassessment.id.in_(ras_ids) if ras_ids else False,
                ),
            )
        ).all()
        for ras in ras_rows:
            add_edge(
                _canonical_edge(
                    edge_id=f"sys-ras-inc:{ras.id}:{ras.incident_id}",
                    source_kind="reassessment",
                    source_id=ras.id,
                    target_kind="incident",
                    target_id=ras.incident_id,
                    relationship_type="RELATED_TO",
                    epistemic_category=ras.epistemic_category,
                    rationale=ras.rationale,
                )
            )

    # Deterministic cross-document shared controlled-identifier links (exact record/lot/asset codes only)
    if fnd_ids or inc_ids or dec_ids or src_ids:
        code_owners: dict[str, list[tuple[KnowledgeNodeKind, str, str | None]]] = defaultdict(list)

        if fnd_ids:
            for ins, ev_src_id in db.execute(
                select(MemoryInsight, InsightEvidence.source_id)
                .outerjoin(InsightEvidence, InsightEvidence.insight_id == MemoryInsight.id)
                .where(MemoryInsight.organization_id == org_id, MemoryInsight.id.in_(fnd_ids))
            ):
                for code in _extract_codes(ins.title, ins.description):
                    code_owners[code].append(("finding", ins.id, ev_src_id))

        if inc_ids:
            for inc in db.scalars(select(Incident).where(Incident.organization_id == org_id, Incident.id.in_(inc_ids))):
                codes = _extract_codes(inc.title, inc.description)
                for ident in inc.identifiers or []:
                    if isinstance(ident, dict) and ident.get("value"):
                        codes.add(str(ident["value"]))
                for code in codes:
                    code_owners[code].append(("incident", inc.id, None))

        if src_ids:
            for src in db.scalars(select(Source).where(Source.organization_id == org_id, Source.id.in_(src_ids))):
                for code in _extract_codes(src.name):
                    code_owners[code].append(("source", src.id, src.id))

        for code, owners in code_owners.items():
            dedup = []
            seen_owner: set[tuple[str, str]] = set()
            for kind, rid, src_ref in owners:
                if (kind, rid) not in seen_owner:
                    seen_owner.add((kind, rid))
                    dedup.append((kind, rid, src_ref))
            if len(dedup) < 2:
                continue
            # Connect pairs that come from different source documents or different record types
            anchor_kind, anchor_id, anchor_src = dedup[0]
            for other_kind, other_id, other_src in dedup[1:6]:
                if anchor_src and other_src and anchor_src == other_src and anchor_kind == other_kind:
                    continue
                pair = sorted([(anchor_kind, anchor_id), (other_kind, other_id)])
                a_k, a_id = pair[0]
                b_k, b_id = pair[1]
                add_edge(
                    _canonical_edge(
                        edge_id=f"sys-code:{code}:{a_k}:{a_id}:{b_k}:{b_id}",
                        source_kind=a_k,
                        source_id=a_id,
                        target_kind=b_k,
                        target_id=b_id,
                        relationship_type="RELATED_TO",
                        epistemic_category="observed_fact",
                        rationale=f"Cross-record link via shared identifier {code}.",
                    )
                )

    return edges


def get_knowledge_graph(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    focal_kind: KnowledgeNodeKind | None = None,
    focal_id: str | None = None,
    q: str = "",
    entity_types: list[str] | None = None,
    relationship_types: list[str] | None = None,
    review_statuses: list[str] | None = None,
    include_passages: bool = False,
    limit: int = DEFAULT_NODE_LIMIT,
) -> KnowledgeGraphResponse:
    """Return a bounded, filterable subgraph for the Organizational Knowledge Map."""
    org = require_organization(db, auth=auth, organization_id=organization_id)
    capped_limit = max(1, min(limit, MAX_NODE_LIMIT))
    seed_keys: set[tuple[str, str]] = set()
    focal_key: str | None = None

    if focal_kind and focal_id:
        verify_node_exists(db, org.id, focal_kind, focal_id)
        seed_keys.add((focal_kind, focal_id))
        focal_key = _node_key(focal_kind, focal_id)
    elif q.strip():
        needle = f"%{q.strip()}%"
        for row_id in db.scalars(
            select(Incident.id)
            .where(
                Incident.organization_id == org.id,
                or_(Incident.title.ilike(needle), Incident.description.ilike(needle)),
            )
            .order_by(Incident.occurred_at.desc())
            .limit(12)
        ):
            seed_keys.add(("incident", row_id))
        for row_id in db.scalars(
            select(Decision.id)
            .outerjoin(DecisionVersion, DecisionVersion.id == Decision.active_version_id)
            .where(
                Decision.organization_id == org.id,
                Decision.archived_at.is_(None),
                or_(
                    DecisionVersion.fields["title"].astext.ilike(needle),
                    DecisionVersion.fields["rationale"].astext.ilike(needle),
                ),
            )
            .limit(10)
        ):
            seed_keys.add(("decision", row_id))
        for row_id in db.scalars(
            select(MemoryInsight.id)
            .where(
                MemoryInsight.organization_id == org.id,
                MemoryInsight.archived_at.is_(None),
                or_(MemoryInsight.title.ilike(needle), MemoryInsight.description.ilike(needle)),
            )
            .limit(16)
        ):
            seed_keys.add(("finding", row_id))
        for row_id, row_type in db.execute(
            select(Entity.id, Entity.type)
            .where(
                Entity.organization_id == org.id,
                or_(Entity.name.ilike(needle), Entity.description.ilike(needle)),
            )
            .limit(16)
        ):
            seed_keys.add((row_type, row_id))
        for row_id in db.scalars(
            select(Source.id)
            .where(Source.organization_id == org.id, Source.archived_at.is_(None), Source.name.ilike(needle))
            .limit(10)
        ):
            seed_keys.add(("source", row_id))
    else:
        for row_id in db.scalars(
            select(Incident.id)
            .where(Incident.organization_id == org.id)
            .order_by(Incident.occurred_at.desc(), Incident.id)
            .limit(10)
        ):
            seed_keys.add(("incident", row_id))
        for row_id in db.scalars(
            select(Decision.id)
            .where(Decision.organization_id == org.id, Decision.archived_at.is_(None))
            .order_by(Decision.updated_at.desc(), Decision.id)
            .limit(10)
        ):
            seed_keys.add(("decision", row_id))
        for row_id, row_type in db.execute(
            select(Entity.id, Entity.type)
            .where(Entity.organization_id == org.id)
            .order_by(Entity.updated_at.desc(), Entity.id)
            .limit(20)
        ):
            seed_keys.add((row_type, row_id))
        for row_id in db.scalars(
            select(Source.id)
            .where(Source.organization_id == org.id, Source.archived_at.is_(None))
            .order_by(Source.uploaded_at.asc(), Source.id)
            .limit(10)
        ):
            seed_keys.add(("source", row_id))

        # Round-robin MemoryInsights across sources so all analyzed documents are represented
        insight_rows = db.execute(
            select(MemoryInsight.id, InsightEvidence.source_id)
            .outerjoin(InsightEvidence, InsightEvidence.insight_id == MemoryInsight.id)
            .where(MemoryInsight.organization_id == org.id, MemoryInsight.archived_at.is_(None))
            .order_by(MemoryInsight.created_at.asc(), MemoryInsight.id)
        ).all()
        by_src: dict[str, list[str]] = defaultdict(list)
        seen_ins: set[str] = set()
        for ins_id, src_id in insight_rows:
            if ins_id in seen_ins:
                continue
            seen_ins.add(ins_id)
            by_src[src_id or "__none__"].append(ins_id)
        queues = [list(v) for v in by_src.values()]
        added_findings = 0
        while queues and added_findings < 20:
            next_queues = []
            for q_list in queues:
                if q_list and added_findings < 20:
                    seed_keys.add(("finding", q_list.pop(0)))
                    added_findings += 1
                if q_list:
                    next_queues.append(q_list)
            queues = next_queues

    if not seed_keys:
        return KnowledgeGraphResponse(focal_key=focal_key, nodes=[], edges=[], truncated=False, total_matching_nodes=0)

    # Fetch persisted edges touching any seed node
    edge_filters = [
        or_(
            and_(KnowledgeEdge.source_kind == kind, KnowledgeEdge.source_id == rid)
            for kind, rid in seed_keys
        ),
        or_(
            and_(KnowledgeEdge.target_kind == kind, KnowledgeEdge.target_id == rid)
            for kind, rid in seed_keys
        ),
    ]
    persisted_rows = db.scalars(
        select(KnowledgeEdge)
        .where(KnowledgeEdge.organization_id == org.id, or_(*edge_filters))
        .order_by(KnowledgeEdge.created_at.desc(), KnowledgeEdge.id)
        .limit(200)
    ).all()
    all_edges = serialize_edges(db, org.id, persisted_rows) + _collect_canonical_edges_for_seeds(
        db, org.id, seed_keys, include_passages=include_passages
    )

    if relationship_types:
        allowed_rel = set(relationship_types)
        all_edges = [e for e in all_edges if e.relationship_type in allowed_rel]
    if review_statuses:
        allowed_rev = set(review_statuses)
        all_edges = [e for e in all_edges if e.review_status in allowed_rev]

    all_candidate_keys: set[tuple[str, str]] = set(seed_keys)
    for edge in all_edges:
        all_candidate_keys.add((edge.source_kind, edge.source_id))
        all_candidate_keys.add((edge.target_kind, edge.target_id))

    if entity_types:
        allowed_types = set(entity_types)
        all_candidate_keys = {
            (k, rid)
            for k, rid in all_candidate_keys
            if k in allowed_types or (focal_kind and focal_id and (k, rid) == (focal_kind, focal_id))
        }

    # Bound nodes deterministically: keep focal + seeds first, prioritizing incidents/decisions/causes over findings/sources
    kind_priority = {
        "incident": 0,
        "decision": 1,
        "cause_hypothesis": 2,
        "reassessment": 3,
        "action": 4,
        "outcome": 4,
        "department": 5,
        "responsibility": 5,
        "finding": 6,
        "source": 7,
        "passage": 8,
    }
    ordered_keys = sorted(
        all_candidate_keys,
        key=lambda item: (
            0 if (focal_kind and focal_id and item == (focal_kind, focal_id)) else 1 if item in seed_keys else 2,
            kind_priority.get(item[0], 9),
            item[1],
        ),
    )
    truncated = len(ordered_keys) > capped_limit
    kept_keys = set(ordered_keys[:capped_limit])

    hydrated = _load_nodes_by_keys(db, org.id, kept_keys)
    kept_edges = [
        edge
        for edge in all_edges
        if edge.source_key in hydrated and edge.target_key in hydrated
    ]

    unshown_neighbors: set[str] = set()
    for edge in all_edges:
        if edge.source_key in hydrated and edge.target_key not in hydrated:
            unshown_neighbors.add(edge.source_key)
        if edge.target_key in hydrated and edge.source_key not in hydrated:
            unshown_neighbors.add(edge.target_key)
    for key, node in hydrated.items():
        if key in unshown_neighbors:
            node.has_more = True

    return KnowledgeGraphResponse(
        focal_key=focal_key,
        nodes=list(hydrated.values()),
        edges=kept_edges,
        truncated=truncated,
        total_matching_nodes=len(ordered_keys),
    )
