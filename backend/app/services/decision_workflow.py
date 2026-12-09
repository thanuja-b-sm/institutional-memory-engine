"""Transactional decision review and incident capture."""

from collections import defaultdict
from unicodedata import normalize
from uuid import uuid4

from sqlalchemy import and_, case, delete, func, or_, select
from sqlalchemy.orm import Session

from app.models import Decision, DecisionArchiveEvent, DecisionCitation, DecisionReview, DecisionVersion, Incident, Source, SourceChunk, User
from app.models.base import utc_now
from app.schemas.decision import (
    ArchiveEvent, DecisionDetail, DecisionFields, DecisionFilters, DecisionSummary, Identifier, IncidentDetail, IncidentSummary,
    IncidentWrite, ReviewDraft, ReviewSubmit, ReviewView, VersionView,
)
from app.schemas.memory import EvidenceReferenceSchema
from app.services.memory_repository import NotFoundError, lock_available_passages, serialize_passage

PAGE_SIZE = 25


class ReviewConflict(ValueError):
    """A competing edit or outcome changed the review."""


def identifier_keys(identifiers: list[Identifier]) -> list[str]:
    return list(dict.fromkeys(
        f"{item.kind}:{normalize('NFC', item.value).casefold()}" for item in identifiers
    ))


def get_decision(db: Session, org: str, decision_id: str, *, lock: bool = False, share: bool = False) -> Decision:
    query = select(Decision).where(Decision.id == decision_id, Decision.organization_id == org)
    if lock or share:
        query = query.with_for_update(read=share)
    decision = db.scalar(query)
    if decision is None:
        raise NotFoundError("Decision unavailable in this workspace.")
    return decision


def get_incident(db: Session, org: str, incident_id: str) -> Incident:
    incident = db.scalar(select(Incident).where(Incident.id == incident_id, Incident.organization_id == org))
    if incident is None:
        raise NotFoundError("Incident unavailable in this workspace.")
    return incident


def open_review(db: Session, decision: Decision) -> DecisionReview | None:
    return db.scalar(select(DecisionReview).where(
        DecisionReview.organization_id == decision.organization_id,
        DecisionReview.decision_id == decision.id,
        DecisionReview.closed_at.is_(None),
    ))


def _active_version(db: Session, decision: Decision) -> DecisionVersion | None:
    return db.get(DecisionVersion, decision.active_version_id) if decision.active_version_id else None


def citation_references(
    db: Session, org: str, *, review_ids: list[str] | None = None, version_ids: list[str] | None = None,
    incident_id: str | None = None,
) -> dict[str, list[EvidenceReferenceSchema]]:
    target = or_(
        DecisionCitation.review_id.in_(review_ids or []),
        DecisionCitation.version_id.in_(version_ids or []),
        DecisionCitation.incident_id == incident_id if incident_id else False,
    )
    rows = db.execute(
        select(DecisionCitation, Source, SourceChunk)
        .join(Source, Source.id == DecisionCitation.source_id)
        .join(SourceChunk, SourceChunk.id == DecisionCitation.passage_id)
        .where(DecisionCitation.organization_id == org, target)
        .order_by(DecisionCitation.id)
    )
    result = defaultdict(list)
    for citation, source, passage in rows:
        result[citation.review_id or citation.version_id or citation.incident_id].append(
            serialize_passage(source, passage)
        )
    return result


def new_citation_sources(db: Session, org: str, passage_ids: list[int]) -> dict[int, str]:
    available = {chunk.id: chunk.source_id for chunk in lock_available_passages(db, org, set(passage_ids))}
    if available.keys() != set(passage_ids):
        raise NotFoundError("One or more passages are unavailable for a new citation.")
    return available


def _review_view(row: DecisionReview, evidence: list[EvidenceReferenceSchema]) -> ReviewView:
    return ReviewView(
        id=row.id, revision=row.revision, incident_id=row.incident_id,
        base_version_id=row.base_version_id, approved_version_id=row.approved_version_id,
        fields=DecisionFields.model_validate(row.draft), evidence=evidence, outcome=row.outcome,
        reason=row.reason, reviewer_name=row.reviewer_name, closed_at=row.closed_at,
    )


def review_view(db: Session, row: DecisionReview) -> ReviewView:
    citations = citation_references(db, row.organization_id, review_ids=[row.id])
    return _review_view(row, citations[row.id])


def decision_status():
    return case(
        (Decision.terminal_status.is_not(None), Decision.terminal_status),
        (Decision.active_version_id.is_(None), "draft"),
        (DecisionVersion.fields["effective_date"].astext > utc_now().date().isoformat(), "scheduled"),
        else_="active",
    )


def _decision_summaries(org: str, filters: DecisionFilters | None = None):
    fields = func.coalesce(DecisionVersion.fields, DecisionReview.draft)
    today = utc_now().date().isoformat()
    due = func.coalesce(and_(
        Decision.terminal_status.is_(None), Decision.active_version_id.is_not(None),
        or_(fields["review_date"].astext <= today, fields["expiry_date"].astext <= today),
    ), False)
    no_evidence = ~select(DecisionCitation.id).where(
        DecisionCitation.organization_id == org,
        or_(DecisionCitation.version_id == DecisionVersion.id,
            and_(Decision.active_version_id.is_(None), DecisionCitation.review_id == DecisionReview.id)),
    ).exists()
    status = decision_status()
    query = (
        select(Decision.id.label("id"), fields["title"].astext.label("title"),
               DecisionVersion.number.label("active_version"), DecisionReview.id.is_not(None).label("has_open_review"),
               Decision.updated_at, status.label("status"), Decision.archived_at,
               due.label("review_due"), no_evidence.label("missing_evidence"))
        .outerjoin(DecisionVersion, DecisionVersion.id == Decision.active_version_id)
        .outerjoin(DecisionReview, (DecisionReview.decision_id == Decision.id) & (DecisionReview.closed_at.is_(None)))
        .where(Decision.organization_id == org)
        .order_by(Decision.updated_at.desc(), Decision.id)
    )
    if filters is None:
        return query
    query = query.where(Decision.archived_at.is_not(None) if filters.archived else Decision.archived_at.is_(None))
    if filters.status:
        query = query.where(status == filters.status)
    if filters.review:
        query = query.where(due if filters.review == "due" else DecisionReview.id.is_not(None))
    if filters.missing_evidence:
        query = query.where(no_evidence)
    for name in ("owner", "department"):
        value = getattr(filters, name)
        if value:
            query = query.where(func.lower(fields[name].astext) == func.lower(value))
    for kind in ("asset", "lot"):
        value = getattr(filters, kind)
        if value:
            keys = identifier_keys([Identifier(kind=kind, value=value)])
            query = query.where(or_(DecisionVersion.identifier_keys.overlap(keys),
                                    and_(Decision.active_version_id.is_(None),
                                         DecisionReview.draft_identifier_keys.overlap(keys))))
    if filters.effective_from:
        query = query.where(fields["effective_date"].astext >= filters.effective_from.isoformat())
    if filters.effective_to:
        query = query.where(fields["effective_date"].astext <= filters.effective_to.isoformat())
    return query


def _summaries(db: Session, query) -> list[DecisionSummary]:
    return [DecisionSummary.model_validate(row) for row in db.execute(query).mappings()]


def decision_summary(db: Session, decision: Decision) -> DecisionSummary:
    query = _decision_summaries(decision.organization_id).where(Decision.id == decision.id)
    return DecisionSummary.model_validate(db.execute(query).mappings().one())


def list_decisions(db: Session, org: str, offset: int, filters: DecisionFilters) -> list[DecisionSummary]:
    return _summaries(db, _decision_summaries(org, filters).limit(PAGE_SIZE).offset(offset))


def list_incidents(db: Session, org: str, offset: int) -> list[IncidentSummary]:
    rows = db.scalars(select(Incident).where(Incident.organization_id == org)
                      .order_by(Incident.occurred_at.desc(), Incident.id).limit(PAGE_SIZE).offset(offset))
    return [IncidentSummary.model_validate(row) for row in rows]


def decision_detail(db: Session, decision: Decision) -> DecisionDetail:
    # Load the pointer and its versions in one coherent PostgreSQL snapshot.
    rows = db.execute(
        select(Decision, DecisionVersion).outerjoin(DecisionVersion, DecisionVersion.decision_id == Decision.id)
        .where(Decision.id == decision.id).order_by(DecisionVersion.number.desc())
        .execution_options(populate_existing=True)
    ).all()
    decision = rows[0][0]
    versions = [row for _, row in rows if row is not None]
    reviews = list(db.scalars(
        select(DecisionReview).where(DecisionReview.decision_id == decision.id)
        .order_by(DecisionReview.closed_at.desc().nulls_first(), DecisionReview.id)
    ))
    pending = next((row for row in reviews if row.closed_at is None and row.base_version_id == decision.active_version_id), None)
    citations = citation_references(db, decision.organization_id,
                                     review_ids=[row.id for row in reviews], version_ids=[row.id for row in versions])
    summary = decision_summary(db, decision)
    archive_history = db.scalars(select(DecisionArchiveEvent).where(
        DecisionArchiveEvent.organization_id == decision.organization_id,
        DecisionArchiveEvent.decision_id == decision.id,
    ).order_by(DecisionArchiveEvent.occurred_at.desc(), DecisionArchiveEvent.id.desc()))
    return DecisionDetail(
        **summary.model_dump(),
        open_review=_review_view(pending, citations[pending.id]) if pending else None,
        archive_history=[ArchiveEvent.model_validate(event) for event in archive_history],
        history=[_review_view(row, citations[row.id]) for row in reviews if row.closed_at is not None],
        versions=[VersionView(id=row.id, number=row.number, fields=DecisionFields.model_validate(row.fields),
                              evidence=citations[row.id]) for row in versions],
    )


def incident_detail(db: Session, incident: Incident) -> IncidentDetail:
    org = incident.organization_id
    linked = select(DecisionReview.decision_id).where(
        DecisionReview.organization_id == org, DecisionReview.incident_id == incident.id,
    )
    return IncidentDetail(
        id=incident.id, title=incident.title, description=incident.description, occurred_at=incident.occurred_at,
        identifiers=[Identifier.model_validate(item) for item in incident.identifiers],
        evidence=citation_references(db, org, incident_id=incident.id)[incident.id],
        decisions=_summaries(db, _decision_summaries(org).where(Decision.id.in_(linked))),
    )


def create_incident(db: Session, org: str, payload: IncidentWrite) -> IncidentDetail:
    sources = new_citation_sources(db, org, payload.passage_ids)
    incident = Incident(
        id=str(uuid4()), organization_id=org, title=payload.title, description=payload.description,
        occurred_at=payload.occurred_at, identifiers=[item.model_dump() for item in payload.identifiers],
        identifier_keys=identifier_keys(payload.identifiers),
    )
    db.add(incident)
    db.flush()
    for passage_id in dict.fromkeys(payload.passage_ids):
        db.add(DecisionCitation(organization_id=org, incident_id=incident.id,
                                source_id=sources[passage_id], passage_id=passage_id))
    db.flush()
    result = incident_detail(db, incident)
    db.commit()
    return result


def create_decision(db: Session, org: str, title: str, incident_id: str | None) -> DecisionDetail:
    if incident_id:
        get_incident(db, org, incident_id)
    decision = Decision(id=str(uuid4()), organization_id=org)
    db.add(decision)
    db.flush()
    db.add(DecisionReview(id=str(uuid4()), organization_id=org, decision_id=decision.id,
                          incident_id=incident_id, draft=DecisionFields(title=title).model_dump(mode="json")))
    db.flush()
    result = decision_detail(db, decision)
    db.commit()
    return result


def start_review(db: Session, decision: Decision, incident_id: str | None) -> ReviewView:
    org = decision.organization_id
    if decision.archived_at or decision.terminal_status:
        raise ReviewConflict("This decision is no longer open to review.")
    if incident_id:
        get_incident(db, org, incident_id)
    if open_review(db, decision):
        raise ReviewConflict("A review is already open. Reload the decision to continue it.")
    version = _active_version(db, decision)
    if version is None:
        raise ReviewConflict("Approve the initial draft before opening a review.")
    review = DecisionReview(id=str(uuid4()), organization_id=org, decision_id=decision.id,
                            incident_id=incident_id, base_version_id=version.id, draft=version.fields,
                            draft_identifier_keys=version.identifier_keys)
    decision.updated_at = utc_now()
    db.add(review)
    db.flush()
    for source_id, passage_id in db.execute(select(DecisionCitation.source_id, DecisionCitation.passage_id)
                                            .where(DecisionCitation.version_id == version.id)
                                            .order_by(DecisionCitation.id)):
        db.add(DecisionCitation(organization_id=org, source_id=source_id,
                                passage_id=passage_id, review_id=review.id))
    db.flush()
    result = review_view(db, review)
    db.commit()
    return result


def _replace_review_citations(db: Session, review: DecisionReview, passage_ids: list[int]) -> dict[int, str]:
    org = review.organization_id
    current = dict(db.execute(
        select(DecisionCitation.passage_id, DecisionCitation.source_id).where(DecisionCitation.review_id == review.id)
    ).all())
    current.update(new_citation_sources(db, org, list(set(passage_ids) - current.keys())))
    db.execute(delete(DecisionCitation).where(DecisionCitation.review_id == review.id))
    selected = {passage_id: current[passage_id] for passage_id in passage_ids}
    for passage_id, source_id in selected.items():
        db.add(DecisionCitation(organization_id=org, review_id=review.id, source_id=source_id, passage_id=passage_id))
    return selected


def write_review(
    db: Session, decision: Decision, review_id: str, payload: ReviewDraft, actor: User,
) -> ReviewView:
    org = decision.organization_id
    review = db.scalar(select(DecisionReview).where(
        DecisionReview.id == review_id, DecisionReview.decision_id == decision.id, DecisionReview.organization_id == org,
    ))
    if review is None:
        raise NotFoundError("Review unavailable in this decision.")
    if (decision.archived_at or decision.terminal_status or review.closed_at
            or review.revision != payload.revision or review.base_version_id != decision.active_version_id):
        raise ReviewConflict("The review changed. Reload the current review before submitting again.")
    citations = _replace_review_citations(db, review, payload.passage_ids)
    previous = DecisionFields.model_validate(review.draft)
    fields = payload.fields
    optional = {
        key: getattr(previous, key) for key in (
            "alternatives", "owner", "department", "contributors", "exclusions",
            "expected_outcome", "observed_outcome", "review_date", "expiry_date",
        ) if key not in fields.model_fields_set
    }
    fields = fields.model_copy(update=optional)
    if fields.effective_date and any(day and day < fields.effective_date
                                     for day in (fields.review_date, fields.expiry_date)):
        raise ValueError("Review and expiry dates must be on or after the effective date.")
    review.draft = fields.model_dump(mode="json")
    review.draft_identifier_keys = identifier_keys(payload.fields.identifiers)
    review.revision += 1
    decision.updated_at = utc_now()
    if isinstance(payload, ReviewSubmit):
        _apply_outcome(db, decision, review, payload, actor, citations)
    db.flush()
    result = review_view(db, review)
    db.commit()
    return result


def _apply_outcome(
    db: Session, decision: Decision, review: DecisionReview, payload: ReviewSubmit,
    actor: User, citations: dict[int, str],
) -> None:
    current = _active_version(db, decision)
    allowed = {"revise", "reaffirm", "defer", "expire", "revoke"} if current else {"approve"}
    if payload.outcome not in allowed:
        raise ValueError("This outcome is unavailable for the current review.")
    if payload.outcome in {"approve", "revise"}:
        fields = DecisionFields.model_validate(review.draft)
        if not all((fields.rationale, fields.assumptions, fields.scope, fields.authority,
                    fields.effective_date, fields.review_condition)):
            raise ValueError("Complete the rationale, assumptions, scope, authority, effective date, and review condition.")
        if current and fields.effective_date > utc_now().date():
            # Preserve existing scheduled approvals while preventing a future replacement of an active version.
            if current.fields.get("effective_date") != fields.effective_date.isoformat():
                raise ValueError("A revised decision must take effect today or earlier.")
        version = DecisionVersion(
            id=str(uuid4()), organization_id=decision.organization_id, decision_id=decision.id,
            number=current.number + 1 if current else 1, fields=review.draft,
            identifier_keys=identifier_keys(fields.identifiers),
        )
        db.add(version)
        db.flush()
        for passage_id, source_id in citations.items():
            db.add(DecisionCitation(organization_id=decision.organization_id, version_id=version.id,
                                    passage_id=passage_id, source_id=source_id))
        decision.active_version_id = version.id
        # Avoid flushing a half-finalized outcome.
        review.approved_version_id = version.id
    if payload.outcome in {"expire", "revoke"}:
        decision.terminal_status = "expired" if payload.outcome == "expire" else "revoked"
    review.outcome = payload.outcome
    review.reason = payload.reason
    review.closed_at = utc_now()
    review.reviewer_id = actor.id
    review.reviewer_name = actor.full_name


def set_archived(db: Session, decision: Decision, archived: bool, actor: User) -> DecisionDetail:
    if archived and decision.active_version_id and not decision.terminal_status:
        raise ReviewConflict("Expire or revoke this decision before archiving it.")
    if archived != (decision.archived_at is not None):
        now = utc_now()
        decision.archived_at = now if archived else None
        decision.updated_at = now
        db.add(DecisionArchiveEvent(
            organization_id=decision.organization_id, decision_id=decision.id, archived=archived,
            actor_id=actor.id, actor_name=actor.full_name, occurred_at=now,
        ))
        db.flush()
    result = decision_detail(db, decision)
    db.commit()
    return result
