"""Find related institutional records and current passages in the same workspace."""

from collections import Counter

from sqlalchemy import case, func, literal, or_, select, type_coerce
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models import Decision, DecisionCitation, DecisionReview, DecisionVersion, Incident, Source, SourceChunk
from app.schemas.decision import DecisionFields, Identifier, MatchRequest, MatchResult, RelatedRecord
from app.services.decision_workflow import get_incident, identifier_keys
from app.services.evidence_search import PASSAGE_LIMIT, PASSAGES_PER_SOURCE, lexical_query, passage_scope
from app.services.local_retrieval import retrieve_evidence
from app.services.memory_repository import NotFoundError, serialize_passage


def _rank_records(db: Session, statement, *, title, record_id, linked, identifiers, vector, query):
    text_match = vector.bool_op("@@")(query) if query is not None else literal(False)
    rank = case((linked, 0), (identifiers, 1), else_=2)
    score = func.ts_rank_cd(vector, query) if query is not None else literal(0)
    rows = db.execute(
        statement.add_columns(title, rank).where(or_(linked, identifiers, text_match))
        .order_by(rank, score.desc().nulls_last(), record_id).limit(12)
    )
    reasons = ("linked", "identifier", "text")
    return [RelatedRecord(id=row_id, title=name, reason=reasons[priority]) for row_id, name, priority in rows]


def match_records(db: Session, org: str, payload: MatchRequest, settings: Settings) -> MatchResult:
    identifiers = list(payload.identifiers)
    context = []
    version_id = None
    if payload.decision_id:
        # Fetch the active snapshot or initial draft together so approval cannot race this read.
        current = db.execute(
            select(Decision.active_version_id, func.coalesce(DecisionVersion.fields, DecisionReview.draft))
            .select_from(Decision).outerjoin(DecisionVersion, DecisionVersion.id == Decision.active_version_id)
            .outerjoin(DecisionReview, (DecisionReview.decision_id == Decision.id)
                       & DecisionReview.closed_at.is_(None) & Decision.active_version_id.is_(None))
            .where(Decision.organization_id == org, Decision.id == payload.decision_id)
        ).one_or_none()
        if current is None:
            raise NotFoundError("Decision unavailable in this workspace.")
        version_id, snapshot = current
        fields = DecisionFields.model_validate(snapshot)
        identifiers.extend(fields.identifiers)
        context.append(fields.title)
    if payload.incident_id:
        incident = get_incident(db, org, payload.incident_id)
        identifiers.extend(Identifier.model_validate(item) for item in incident.identifiers)
        context.append(incident.title)

    known_identifiers = identifier_keys(identifiers)
    question = payload.question or " ".join([*(item.value for item in identifiers), *context])
    query = lexical_query(question)
    reviews = select(DecisionReview.decision_id).where(
        DecisionReview.organization_id == org, DecisionReview.incident_id == payload.incident_id,
    )
    decisions = _rank_records(
        db, select(Decision.id).outerjoin(DecisionVersion, DecisionVersion.id == Decision.active_version_id)
        .outerjoin(DecisionReview, (DecisionReview.decision_id == Decision.id)
                   & DecisionReview.closed_at.is_(None) & Decision.active_version_id.is_(None))
        .where(Decision.organization_id == org, Decision.archived_at.is_(None),
               Decision.id != (payload.decision_id or "")),
        title=func.coalesce(DecisionVersion.fields["title"].astext, DecisionReview.draft["title"].astext),
        record_id=Decision.id,
        linked=Decision.id.in_(reviews) if payload.incident_id else literal(False),
        identifiers=or_(DecisionVersion.identifier_keys.overlap(known_identifiers),
                        DecisionReview.draft_identifier_keys.overlap(known_identifiers)),
        vector=type_coerce(func.coalesce(DecisionVersion.search_vector, DecisionReview.draft_search_vector),
                           DecisionVersion.search_vector.type),
        query=query,
    )
    incidents = _rank_records(
        db, select(Incident.id).where(Incident.organization_id == org, Incident.id != (payload.incident_id or "")),
        title=Incident.title, record_id=Incident.id,
        linked=Incident.id.in_(select(DecisionReview.incident_id).where(
            DecisionReview.organization_id == org, DecisionReview.decision_id == payload.decision_id,
        )) if payload.decision_id else literal(False),
        identifiers=Incident.identifier_keys.overlap(known_identifiers),
        vector=Incident.search_vector, query=query,
    )
    passages, retrieval = retrieve_evidence(db, org, question, payload.source_ids, settings)
    if version_id or payload.incident_id:
        links = select(DecisionCitation.passage_id).where(
            DecisionCitation.organization_id == org,
            or_(
                DecisionCitation.version_id == version_id if version_id else False,
                DecisionCitation.incident_id == payload.incident_id if payload.incident_id else False,
            ),
        )
        # Apply both the workspace and evidence eligibility filters to previously linked passages.
        linked = db.execute(passage_scope(
            select(SourceChunk, Source), org, payload.source_ids,
        ).where(SourceChunk.id.in_(links)).order_by(SourceChunk.id))
        passages = [serialize_passage(source, chunk) for chunk, source in linked] + passages
    selected = {}
    counts: Counter[str] = Counter()
    for passage in passages:
        if passage.id not in selected and counts[passage.source_id] < PASSAGES_PER_SOURCE:
            selected[passage.id] = passage
            counts[passage.source_id] += 1
        if len(selected) == PASSAGE_LIMIT:
            break
    return MatchResult(decisions=decisions, incidents=incidents, passages=list(selected.values()), retrieval=retrieval)
