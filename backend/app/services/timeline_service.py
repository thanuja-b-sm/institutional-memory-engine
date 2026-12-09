"""Service layer for Organizational Timeline, Initiatives, Accountability, Dependencies, and History."""

from collections import defaultdict, deque
from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.models import (
    Decision,
    DecisionCitation,
    DecisionReview,
    DecisionVersion,
    Incident,
    IncidentReassessment,
    Initiative,
    InsightEvidence,
    MemoryInsight,
    OrganizationMembership,
    Source,
    SourceChunk,
    TimelineAssignment,
    TimelineDependency,
    TimelineHistory,
    TimelineItem,
    User,
)
from app.models.base import utc_now
from app.schemas.timeline import (
    ExecutionPatternSchema,
    InitiativeCreateRequest,
    InitiativeSchema,
    InitiativeUpdateRequest,
    RelatedRecordLinkSchema,
    SummaryFilter,
    TimelineAssignmentInput,
    TimelineAssignmentReplaceRequest,
    TimelineAssignmentSchema,
    TimelineDependencyCreateRequest,
    TimelineDependencySchema,
    TimelineEntrySchema,
    TimelineEvidenceRefSchema,
    TimelineFeedResponse,
    TimelineHistorySchema,
    TimelineItemCreateRequest,
    TimelineItemUpdateRequest,
    TimelineMemberOptionSchema,
    TimelineOverviewSchema,
    TimelineSuggestionReviewRequest,
)
from app.services.auth_service import AuthContext, AuthorizationError
from app.services.memory_repository import passage_locator, require_organization

ADMIN_ROLES: frozenset[str] = frozenset({"owner", "admin"})
OPEN_EXECUTION_STATUSES = {"approved", "planned", "in_progress", "at_risk", "blocked", "on_hold"}


def _iso(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return dt.astimezone(timezone.utc).isoformat()


def _parse_dt(value: str | None, *, field_label: str) -> datetime | None:
    if value is None:
        return None
    raw = value.strip()
    if not raw:
        return None
    if len(raw) == 10 and raw[4] == "-" and raw[7] == "-":
        raw = f"{raw}T00:00:00+00:00"
    elif raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(raw)
    except ValueError as exc:
        raise ValueError(f"Invalid {field_label} date/time format.") from exc
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _validate_range(start: datetime | None, end: datetime | None, *, label: str) -> None:
    if start is not None and end is not None and end < start:
        raise ValueError(f"{label} end date cannot be earlier than start date.")


def _require_admin(auth: AuthContext, org_id: str, action: str) -> None:
    role = next((m.role for m in auth.memberships if m.organization_id == org_id), None)
    if role not in ADMIN_ROLES:
        raise AuthorizationError(f"Only workspace owners and admins can {action}.")


def _resolve_member(
    db: Session,
    org_id: str,
    user_id: str | None,
    fallback_name: str | None,
) -> tuple[str | None, str, bool]:
    if user_id:
        row = db.execute(
            select(OrganizationMembership, User)
            .join(User, User.id == OrganizationMembership.user_id)
            .where(
                OrganizationMembership.organization_id == org_id,
                OrganizationMembership.user_id == user_id,
                User.is_active.is_(True),
            )
        ).first()
        if row is None:
            raise ValueError("Selected assignee is not an active member of this workspace.")
        _membership, user = row
        return user.id, user.full_name, False
    cleaned = (fallback_name or "").strip()
    if not cleaned:
        raise ValueError("Assignee must specify an existing workspace member or an external name/team.")
    return None, cleaned, True


def _resolve_workspace_members(db: Session, org_id: str) -> list[TimelineMemberOptionSchema]:
    rows = db.execute(
        select(OrganizationMembership, User)
        .join(User, User.id == OrganizationMembership.user_id)
        .where(OrganizationMembership.organization_id == org_id, User.is_active.is_(True))
        .order_by(User.full_name.asc())
    ).all()
    return [
        TimelineMemberOptionSchema(user_id=user.id, full_name=user.full_name, role=membership.role)
        for membership, user in rows
    ]


def _validate_related_ids(
    db: Session,
    org_id: str,
    *,
    incident_id: str | None = None,
    decision_id: str | None = None,
    finding_id: str | None = None,
) -> None:
    if incident_id:
        if db.scalar(select(Incident.id).where(Incident.organization_id == org_id, Incident.id == incident_id)) is None:
            raise LookupError("Referenced incident does not exist in this workspace.")
    if decision_id:
        if db.scalar(select(Decision.id).where(Decision.organization_id == org_id, Decision.id == decision_id)) is None:
            raise LookupError("Referenced decision does not exist in this workspace.")
    if finding_id:
        if db.scalar(select(MemoryInsight.id).where(MemoryInsight.organization_id == org_id, MemoryInsight.id == finding_id)) is None:
            raise LookupError("Referenced finding does not exist in this workspace.")


def _validate_evidence_refs(db: Session, org_id: str, refs: list[TimelineEvidenceRefSchema]) -> list[dict]:
    out: list[dict] = []
    for ref in refs:
        doc_title = ref.document_title
        locator = ref.locator
        if ref.source_chunk_id is not None:
            row = db.execute(
                select(SourceChunk, Source)
                .join(Source, Source.id == SourceChunk.source_id)
                .where(Source.organization_id == org_id, SourceChunk.id == ref.source_chunk_id)
            ).first()
            if row is None:
                raise LookupError("Referenced evidence passage does not exist in this workspace.")
            chunk, src = row
            doc_title = doc_title or src.name
            loc = passage_locator(chunk)
            locator = locator or (loc.model_dump() if loc else None)
            out.append({
                "sourceId": src.id,
                "sourceChunkId": chunk.id,
                "documentTitle": doc_title,
                "quote": ref.quote,
                "locator": locator,
            })
        elif ref.source_id is not None:
            src = db.scalar(select(Source).where(Source.organization_id == org_id, Source.id == ref.source_id))
            if src is None:
                raise LookupError("Referenced source document does not exist in this workspace.")
            out.append({
                "sourceId": src.id,
                "sourceChunkId": None,
                "documentTitle": doc_title or src.name,
                "quote": ref.quote,
                "locator": locator,
            })
    return out


def _record_history(
    db: Session,
    *,
    org_id: str,
    target_kind: str,
    target_id: str,
    event_type: str,
    actor: AuthContext,
    field_name: str | None = None,
    previous_value: str | None = None,
    new_value: str | None = None,
    reason: str | None = None,
) -> None:
    db.add(
        TimelineHistory(
            organization_id=org_id,
            target_kind=target_kind,
            target_id=target_id,
            event_type=event_type,
            field_name=field_name,
            previous_value=previous_value,
            new_value=new_value,
            reason=(reason or "").strip() or None,
            actor_user_id=actor.user.id,
            actor_name=actor.user.full_name,
            occurred_at=utc_now(),
        )
    )


def _create_assignments(
    db: Session,
    *,
    org_id: str,
    actor: AuthContext,
    assignments: list[TimelineAssignmentInput],
    timeline_item_id: str | None = None,
    initiative_id: str | None = None,
) -> None:
    now = utc_now()
    for item in assignments:
        if item.role == "responsible_team":
            team = (item.team_name or item.assignee_name or "").strip()
            if not team:
                raise ValueError("Responsible team assignment requires a team name.")
            uid, name, external = None, team, False
        else:
            uid, name, external = _resolve_member(db, org_id, item.assignee_user_id, item.assignee_name)
            team = (item.team_name or "").strip() or None
        db.add(
            TimelineAssignment(
                id=f"tasn-{uuid4().hex[:12]}",
                organization_id=org_id,
                timeline_item_id=timeline_item_id,
                initiative_id=initiative_id,
                role=item.role,
                assignee_user_id=uid,
                assignee_name=name,
                team_name=team,
                is_external_unverified=bool(item.is_external_unverified or external),
                active=True,
                assigned_by_id=actor.user.id,
                assigned_by_name=actor.user.full_name,
                assigned_at=now,
                change_reason=(item.change_reason or "").strip() or None,
            )
        )


def _serialize_assignment(row: TimelineAssignment) -> TimelineAssignmentSchema:
    return TimelineAssignmentSchema(
        id=row.id,
        role=row.role,  # type: ignore[arg-type]
        assignee_user_id=row.assignee_user_id,
        assignee_name=row.assignee_name,
        team_name=row.team_name,
        is_external_unverified=row.is_external_unverified,
        active=row.active,
        assigned_by_name=row.assigned_by_name,
        assigned_at=_iso(row.assigned_at) or "",
        ended_at=_iso(row.ended_at),
        change_reason=row.change_reason,
    )


def _serialize_history(row: TimelineHistory) -> TimelineHistorySchema:
    return TimelineHistorySchema(
        id=row.id,
        target_kind=row.target_kind,  # type: ignore[arg-type]
        target_id=row.target_id,
        event_type=row.event_type,
        field_name=row.field_name,
        previous_value=row.previous_value,
        new_value=row.new_value,
        reason=row.reason,
        actor_name=row.actor_name,
        occurred_at=_iso(row.occurred_at) or "",
    )


def _compute_delay_metrics(
    *,
    status: str,
    review_state: str,
    planned_end: datetime | None,
    revised_end: datetime | None,
    actual_end: datetime | None,
    now: datetime,
) -> tuple[bool, int | None]:
    target = revised_end or planned_end
    if status == "completed" and actual_end is not None and planned_end is not None:
        days = (actual_end.date() - planned_end.date()).days
        return False, days if days > 0 else 0
    if review_state == "approved" and status in OPEN_EXECUTION_STATUSES and target is not None and target < now:
        days = max(1, (now.date() - target.date()).days)
        return True, days
    return False, None


def _serialize_initiative(
    row: Initiative,
    *,
    items: list[TimelineItem],
    assignments: list[TimelineAssignment],
    history: list[TimelineHistory],
    now: datetime,
) -> InitiativeSchema:
    relevant = [it for it in items if it.review_state != "rejected" and it.status != "cancelled"]
    total = len(relevant)
    completed = sum(1 for it in relevant if it.status == "completed")
    overdue = sum(
        1
        for it in relevant
        if _compute_delay_metrics(
            status=it.status,
            review_state=it.review_state,
            planned_end=it.planned_end,
            revised_end=it.revised_end,
            actual_end=it.actual_end,
            now=now,
        )[0]
    )
    progress = round((completed / total) * 100) if total else (100 if row.status == "completed" else 0)
    _, delay_days = _compute_delay_metrics(
        status=row.status,
        review_state=row.review_state,
        planned_end=row.planned_end,
        revised_end=row.revised_end,
        actual_end=row.actual_end,
        now=now,
    )
    return InitiativeSchema(
        id=row.id,
        title=row.title,
        description=row.description,
        objectives=row.objectives,
        priority=row.priority,  # type: ignore[arg-type]
        status=row.status,  # type: ignore[arg-type]
        review_state=row.review_state,  # type: ignore[arg-type]
        origin=row.origin,  # type: ignore[arg-type]
        planned_start=_iso(row.planned_start),
        planned_end=_iso(row.planned_end),
        revised_end=_iso(row.revised_end),
        actual_start=_iso(row.actual_start),
        actual_end=_iso(row.actual_end),
        date_precision=row.date_precision,  # type: ignore[arg-type]
        period_label=row.period_label,
        delay_reason=row.delay_reason,
        delay_days=delay_days,
        expected_outcome=row.expected_outcome,
        actual_outcome=row.actual_outcome,
        owner_user_id=row.owner_user_id,
        owner_name=row.owner_name,
        planned_by_name=row.planned_by_name,
        approved_by_name=row.approved_by_name,
        approved_at=_iso(row.approved_at),
        teams=list(row.teams or []),
        related_records=[RelatedRecordLinkSchema.model_validate(r) for r in (row.related_records or [])],
        evidence_refs=[TimelineEvidenceRefSchema.model_validate(e) for e in (row.evidence_refs or [])],
        total_items=total,
        completed_items=completed,
        overdue_items=overdue,
        progress_percent=progress,
        assignments=[_serialize_assignment(a) for a in assignments],
        history=[_serialize_history(h) for h in history],
    )


def _serialize_item_entry(
    item: TimelineItem,
    *,
    initiative_title: str | None,
    assignments: list[TimelineAssignment],
    dependencies: list[TimelineDependencySchema],
    history: list[TimelineHistory],
    now: datetime,
) -> TimelineEntrySchema:
    active_assns = [a for a in assignments if a.active]
    owner = next(
        (a.assignee_name for a in active_assns if a.role == "accountable_owner"),
        next((a.assignee_name for a in active_assns if a.role == "responsible_person"), None),
    )
    team = next(
        (a.team_name or a.assignee_name for a in active_assns if a.role == "responsible_team"),
        next((a.team_name for a in active_assns if a.team_name), None),
    )
    is_overdue, delay_days = _compute_delay_metrics(
        status=item.status,
        review_state=item.review_state,
        planned_end=item.planned_end,
        revised_end=item.revised_end,
        actual_end=item.actual_end,
        now=now,
    )
    display_start = item.actual_start or item.revised_start or item.planned_start or item.revised_end or item.planned_end or item.actual_end
    display_end = item.actual_end or item.revised_end or item.planned_end or display_start
    workstream = team or initiative_title or "Operations & Execution"
    return TimelineEntrySchema(
        id=item.id,
        side="execution",
        entry_kind=item.item_kind,  # type: ignore[arg-type]
        title=item.title,
        description=item.description,
        initiative_id=item.initiative_id,
        initiative_title=initiative_title,
        activity_type=item.activity_type,
        priority=item.priority,  # type: ignore[arg-type]
        status=item.status,
        review_state=item.review_state,  # type: ignore[arg-type]
        origin=item.origin,  # type: ignore[arg-type]
        planned_start=_iso(item.planned_start),
        planned_end=_iso(item.planned_end),
        revised_start=_iso(item.revised_start),
        revised_end=_iso(item.revised_end),
        revision_reason=item.revision_reason,
        actual_start=_iso(item.actual_start),
        actual_end=_iso(item.actual_end),
        display_start=_iso(display_start),
        display_end=_iso(display_end),
        date_precision=item.date_precision,  # type: ignore[arg-type]
        period_label=item.period_label,
        is_overdue=is_overdue,
        delay_days=delay_days,
        delay_reason=item.delay_reason,
        expected_outcome=item.expected_outcome or None,
        success_criteria=item.success_criteria or None,
        actual_outcome=item.actual_outcome,
        owner_name=owner,
        team_name=team,
        workstream=workstream,
        related_incident_id=item.related_incident_id,
        related_decision_id=item.related_decision_id,
        related_finding_id=item.related_finding_id,
        assignments=[_serialize_assignment(a) for a in assignments],
        dependencies=dependencies,
        evidence_refs=[TimelineEvidenceRefSchema.model_validate(e) for e in (item.evidence_refs or [])],
        history=[_serialize_history(h) for h in history],
    )


def create_initiative(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    payload: InitiativeCreateRequest,
) -> InitiativeSchema:
    org = require_organization(db, auth=auth, organization_id=organization_id, allowed_roles={"owner", "admin", "member"})
    if payload.status == "approved":
        _require_admin(auth, org.id, "approve an initiative directly")

    p_start = _parse_dt(payload.planned_start, field_label="plannedStart")
    p_end = _parse_dt(payload.planned_end, field_label="plannedEnd")
    _validate_range(p_start, p_end, label="Initiative planned")

    owner_uid: str | None = None
    owner_name: str | None = None
    if payload.owner_user_id or payload.owner_name:
        owner_uid, owner_name, _ = _resolve_member(db, org.id, payload.owner_user_id, payload.owner_name)

    for rel in payload.related_records:
        _validate_related_ids(
            db,
            org.id,
            incident_id=rel.id if rel.kind == "incident" else None,
            decision_id=rel.id if rel.kind == "decision" else None,
            finding_id=rel.id if rel.kind == "finding" else None,
        )
    ev_refs = _validate_evidence_refs(db, org.id, payload.evidence_refs)

    now = utc_now()
    init_id = f"init-{uuid4().hex[:12]}"
    row = Initiative(
        id=init_id,
        organization_id=org.id,
        title=payload.title,
        description=payload.description,
        objectives=payload.objectives,
        priority=payload.priority,
        status=payload.status,
        review_state="approved",
        origin="human",
        planned_start=p_start,
        planned_end=p_end,
        date_precision=payload.date_precision,
        period_label=payload.period_label,
        expected_outcome=payload.expected_outcome,
        owner_user_id=owner_uid,
        owner_name=owner_name,
        planned_by_user_id=auth.user.id,
        planned_by_name=auth.user.full_name,
        approved_by_user_id=auth.user.id if payload.status == "approved" else None,
        approved_by_name=auth.user.full_name if payload.status == "approved" else None,
        approved_at=now if payload.status == "approved" else None,
        teams=payload.teams,
        related_records=[r.model_dump() for r in payload.related_records],
        evidence_refs=ev_refs,
    )
    db.add(row)
    db.flush()

    initial_assns = [
        TimelineAssignmentInput(role="planned_by", assignee_user_id=auth.user.id),
    ]
    if owner_uid or owner_name:
        initial_assns.append(
            TimelineAssignmentInput(role="accountable_owner", assignee_user_id=owner_uid, assignee_name=owner_name)
        )
    if payload.status == "approved":
        initial_assns.append(TimelineAssignmentInput(role="approved_by", assignee_user_id=auth.user.id))
    for t in payload.teams:
        initial_assns.append(TimelineAssignmentInput(role="responsible_team", team_name=t))
    _create_assignments(db, org_id=org.id, actor=auth, assignments=initial_assns, initiative_id=init_id)

    _record_history(
        db,
        org_id=org.id,
        target_kind="initiative",
        target_id=init_id,
        event_type="created",
        actor=auth,
        field_name="status",
        previous_value=None,
        new_value=payload.status,
    )
    db.commit()
    return get_initiative(db, auth=auth, organization_id=org.id, initiative_id=init_id)


def update_initiative(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    initiative_id: str,
    payload: InitiativeUpdateRequest,
) -> InitiativeSchema:
    org = require_organization(db, auth=auth, organization_id=organization_id, allowed_roles={"owner", "admin", "member"})
    row = db.scalar(select(Initiative).where(Initiative.organization_id == org.id, Initiative.id == initiative_id))
    if row is None:
        raise LookupError("Initiative not found.")

    if payload.status in ("approved", "cancelled") and payload.status != row.status:
        _require_admin(auth, org.id, f"mark an initiative as {payload.status}")

    reason = (payload.change_reason or "").strip() or None
    now = utc_now()

    if payload.revised_end is not None:
        new_rev = _parse_dt(payload.revised_end, field_label="revisedEnd")
        _validate_range(row.planned_start, new_rev, label="Initiative revised")
        if new_rev != row.revised_end:
            _record_history(
                db,
                org_id=org.id,
                target_kind="initiative",
                target_id=row.id,
                event_type="date_revised",
                actor=auth,
                field_name="revisedEnd",
                previous_value=_iso(row.revised_end or row.planned_end),
                new_value=_iso(new_rev),
                reason=reason or payload.delay_reason,
            )
            row.revised_end = new_rev

    if payload.actual_start is not None:
        row.actual_start = _parse_dt(payload.actual_start, field_label="actualStart")
    if payload.actual_end is not None:
        a_end = _parse_dt(payload.actual_end, field_label="actualEnd")
        _validate_range(row.actual_start, a_end, label="Initiative actual")
        if a_end != row.actual_end:
            _record_history(
                db,
                org_id=org.id,
                target_kind="initiative",
                target_id=row.id,
                event_type="completed",
                actor=auth,
                field_name="actualEnd",
                previous_value=_iso(row.actual_end),
                new_value=_iso(a_end),
                reason=reason or payload.delay_reason,
            )
            row.actual_end = a_end

    if payload.status is not None and payload.status != row.status:
        prev_status = row.status
        row.status = payload.status
        if payload.status == "approved":
            row.approved_by_user_id = auth.user.id
            row.approved_by_name = auth.user.full_name
            row.approved_at = now
        _record_history(
            db,
            org_id=org.id,
            target_kind="initiative",
            target_id=row.id,
            event_type="status_changed",
            actor=auth,
            field_name="status",
            previous_value=prev_status,
            new_value=payload.status,
            reason=reason,
        )

    if payload.owner_user_id is not None or payload.owner_name is not None:
        uid, name, ext = _resolve_member(db, org.id, payload.owner_user_id, payload.owner_name)
        if name != row.owner_name or uid != row.owner_user_id:
            _record_history(
                db,
                org_id=org.id,
                target_kind="initiative",
                target_id=row.id,
                event_type="responsibility_changed",
                actor=auth,
                field_name="accountable_owner",
                previous_value=row.owner_name,
                new_value=name,
                reason=reason,
            )
            prev_active = db.scalars(
                select(TimelineAssignment).where(
                    TimelineAssignment.organization_id == org.id,
                    TimelineAssignment.initiative_id == row.id,
                    TimelineAssignment.role == "accountable_owner",
                    TimelineAssignment.active.is_(True),
                )
            ).all()
            for old in prev_active:
                old.active = False
                old.ended_at = now
                old.change_reason = reason
            _create_assignments(
                db,
                org_id=org.id,
                actor=auth,
                assignments=[
                    TimelineAssignmentInput(
                        role="accountable_owner",
                        assignee_user_id=uid,
                        assignee_name=name,
                        is_external_unverified=ext,
                        change_reason=reason,
                    )
                ],
                initiative_id=row.id,
            )
            row.owner_user_id = uid
            row.owner_name = name

    if payload.title is not None:
        row.title = payload.title
    if payload.description is not None:
        row.description = payload.description
    if payload.objectives is not None:
        row.objectives = payload.objectives
    if payload.priority is not None:
        row.priority = payload.priority
    if payload.date_precision is not None:
        row.date_precision = payload.date_precision
    if payload.period_label is not None:
        row.period_label = payload.period_label
    if payload.delay_reason is not None:
        row.delay_reason = payload.delay_reason
    if payload.expected_outcome is not None:
        row.expected_outcome = payload.expected_outcome
    if payload.actual_outcome is not None and payload.actual_outcome != row.actual_outcome:
        _record_history(
            db,
            org_id=org.id,
            target_kind="initiative",
            target_id=row.id,
            event_type="outcome_updated",
            actor=auth,
            field_name="actualOutcome",
            previous_value=row.actual_outcome,
            new_value=payload.actual_outcome,
            reason=reason,
        )
        row.actual_outcome = payload.actual_outcome
    if payload.teams is not None:
        row.teams = payload.teams
    if payload.related_records is not None:
        for rel in payload.related_records:
            _validate_related_ids(
                db,
                org.id,
                incident_id=rel.id if rel.kind == "incident" else None,
                decision_id=rel.id if rel.kind == "decision" else None,
                finding_id=rel.id if rel.kind == "finding" else None,
            )
        row.related_records = [r.model_dump() for r in payload.related_records]

    db.commit()
    return get_initiative(db, auth=auth, organization_id=org.id, initiative_id=row.id)


def get_initiative(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    initiative_id: str,
) -> InitiativeSchema:
    org = require_organization(db, auth=auth, organization_id=organization_id)
    row = db.scalar(select(Initiative).where(Initiative.organization_id == org.id, Initiative.id == initiative_id))
    if row is None:
        raise LookupError("Initiative not found.")
    items = db.scalars(
        select(TimelineItem).where(TimelineItem.organization_id == org.id, TimelineItem.initiative_id == row.id)
    ).all()
    assignments = db.scalars(
        select(TimelineAssignment)
        .where(TimelineAssignment.organization_id == org.id, TimelineAssignment.initiative_id == row.id)
        .order_by(TimelineAssignment.assigned_at.desc())
    ).all()
    history = db.scalars(
        select(TimelineHistory)
        .where(
            TimelineHistory.organization_id == org.id,
            TimelineHistory.target_kind == "initiative",
            TimelineHistory.target_id == row.id,
        )
        .order_by(TimelineHistory.occurred_at.desc(), TimelineHistory.id.desc())
    ).all()
    return _serialize_initiative(row, items=items, assignments=assignments, history=history, now=utc_now())


def create_timeline_item(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    payload: TimelineItemCreateRequest,
) -> TimelineEntrySchema:
    org = require_organization(db, auth=auth, organization_id=organization_id, allowed_roles={"owner", "admin", "member"})
    if payload.status in ("approved", "cancelled"):
        _require_admin(auth, org.id, f"create a timeline item directly with status '{payload.status}'")

    if payload.initiative_id:
        if db.scalar(select(Initiative.id).where(Initiative.organization_id == org.id, Initiative.id == payload.initiative_id)) is None:
            raise LookupError("Referenced initiative does not exist in this workspace.")

    _validate_related_ids(
        db,
        org.id,
        incident_id=payload.related_incident_id,
        decision_id=payload.related_decision_id,
        finding_id=payload.related_finding_id,
    )
    p_start = _parse_dt(payload.planned_start, field_label="plannedStart")
    p_end = _parse_dt(payload.planned_end, field_label="plannedEnd")
    _validate_range(p_start, p_end, label="Planned")
    ev_refs = _validate_evidence_refs(db, org.id, payload.evidence_refs)

    item_id = f"tli-{uuid4().hex[:12]}"
    item = TimelineItem(
        id=item_id,
        organization_id=org.id,
        initiative_id=payload.initiative_id,
        item_kind=payload.item_kind,
        activity_type=payload.activity_type,
        title=payload.title,
        description=payload.description,
        priority=payload.priority,
        status=payload.status,
        review_state="approved",
        origin="human",
        planned_start=p_start,
        planned_end=p_end,
        date_precision=payload.date_precision,
        period_label=payload.period_label,
        expected_outcome=payload.expected_outcome,
        success_criteria=payload.success_criteria,
        related_incident_id=payload.related_incident_id,
        related_decision_id=payload.related_decision_id,
        related_finding_id=payload.related_finding_id,
        evidence_refs=ev_refs,
    )
    db.add(item)
    db.flush()

    assns = list(payload.assignments)
    if not any(a.role == "planned_by" for a in assns):
        assns.append(TimelineAssignmentInput(role="planned_by", assignee_user_id=auth.user.id))
    if payload.status == "approved" and not any(a.role == "approved_by" for a in assns):
        assns.append(TimelineAssignmentInput(role="approved_by", assignee_user_id=auth.user.id))
    _create_assignments(db, org_id=org.id, actor=auth, assignments=assns, timeline_item_id=item_id)

    _record_history(
        db,
        org_id=org.id,
        target_kind="timeline_item",
        target_id=item_id,
        event_type="created",
        actor=auth,
        field_name="status",
        previous_value=None,
        new_value=payload.status,
    )
    db.commit()
    return get_timeline_item(db, auth=auth, organization_id=org.id, item_id=item_id)


def update_timeline_item(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    item_id: str,
    payload: TimelineItemUpdateRequest,
) -> TimelineEntrySchema:
    org = require_organization(db, auth=auth, organization_id=organization_id, allowed_roles={"owner", "admin", "member"})
    item = db.scalar(select(TimelineItem).where(TimelineItem.organization_id == org.id, TimelineItem.id == item_id))
    if item is None:
        raise LookupError("Timeline item not found.")

    if payload.status in ("approved", "cancelled") and payload.status != item.status:
        _require_admin(auth, org.id, f"transition timeline item to '{payload.status}'")

    reason = (payload.change_reason or payload.revision_reason or "").strip() or None

    if payload.initiative_id is not None and payload.initiative_id != item.initiative_id:
        if payload.initiative_id != "":
            if db.scalar(select(Initiative.id).where(Initiative.organization_id == org.id, Initiative.id == payload.initiative_id)) is None:
                raise LookupError("Referenced initiative does not exist in this workspace.")
            item.initiative_id = payload.initiative_id
        else:
            item.initiative_id = None

    _validate_related_ids(
        db,
        org.id,
        incident_id=payload.related_incident_id,
        decision_id=payload.related_decision_id,
        finding_id=payload.related_finding_id,
    )

    if payload.planned_start is not None or payload.planned_end is not None:
        p_start = _parse_dt(payload.planned_start, field_label="plannedStart") if payload.planned_start is not None else item.planned_start
        p_end = _parse_dt(payload.planned_end, field_label="plannedEnd") if payload.planned_end is not None else item.planned_end
        _validate_range(p_start, p_end, label="Planned")
        if p_end != item.planned_end and item.planned_end is not None:
            _record_history(
                db,
                org_id=org.id,
                target_kind="timeline_item",
                target_id=item.id,
                event_type="planned_date_confirmed",
                actor=auth,
                field_name="plannedEnd",
                previous_value=_iso(item.planned_end),
                new_value=_iso(p_end),
                reason=reason,
            )
        item.planned_start = p_start
        item.planned_end = p_end

    if payload.revised_start is not None or payload.revised_end is not None:
        r_start = _parse_dt(payload.revised_start, field_label="revisedStart") if payload.revised_start is not None else item.revised_start
        r_end = _parse_dt(payload.revised_end, field_label="revisedEnd") if payload.revised_end is not None else item.revised_end
        _validate_range(r_start or item.planned_start, r_end, label="Revised")
        if r_end != item.revised_end or r_start != item.revised_start:
            _record_history(
                db,
                org_id=org.id,
                target_kind="timeline_item",
                target_id=item.id,
                event_type="date_revised",
                actor=auth,
                field_name="revisedEnd",
                previous_value=_iso(item.revised_end or item.planned_end),
                new_value=_iso(r_end),
                reason=payload.revision_reason or reason or payload.delay_reason,
            )
            item.revised_start = r_start
            item.revised_end = r_end
            if payload.revision_reason is not None:
                item.revision_reason = payload.revision_reason

    if payload.actual_start is not None or payload.actual_end is not None:
        a_start = _parse_dt(payload.actual_start, field_label="actualStart") if payload.actual_start is not None else item.actual_start
        a_end = _parse_dt(payload.actual_end, field_label="actualEnd") if payload.actual_end is not None else item.actual_end
        _validate_range(a_start, a_end, label="Actual")
        if a_end != item.actual_end:
            _record_history(
                db,
                org_id=org.id,
                target_kind="timeline_item",
                target_id=item.id,
                event_type="completed" if a_end else "actual_date_updated",
                actor=auth,
                field_name="actualEnd",
                previous_value=_iso(item.actual_end),
                new_value=_iso(a_end),
                reason=payload.delay_reason or reason,
            )
        item.actual_start = a_start
        item.actual_end = a_end

    if payload.status is not None and payload.status != item.status:
        prev_status = item.status
        item.status = payload.status
        if payload.status == "completed" and item.actual_end is None:
            item.actual_end = utc_now()
        if payload.status == "approved":
            _create_assignments(
                db,
                org_id=org.id,
                actor=auth,
                assignments=[TimelineAssignmentInput(role="approved_by", assignee_user_id=auth.user.id)],
                timeline_item_id=item.id,
            )
        _record_history(
            db,
            org_id=org.id,
            target_kind="timeline_item",
            target_id=item.id,
            event_type="cancelled" if payload.status == "cancelled" else "status_changed",
            actor=auth,
            field_name="status",
            previous_value=prev_status,
            new_value=payload.status,
            reason=reason,
        )

    if payload.title is not None:
        item.title = payload.title
    if payload.item_kind is not None:
        item.item_kind = payload.item_kind
    if payload.activity_type is not None:
        item.activity_type = payload.activity_type
    if payload.description is not None:
        item.description = payload.description
    if payload.priority is not None:
        item.priority = payload.priority
    if payload.date_precision is not None:
        item.date_precision = payload.date_precision
    if payload.period_label is not None:
        item.period_label = payload.period_label
    if payload.delay_reason is not None:
        item.delay_reason = payload.delay_reason
    if payload.expected_outcome is not None:
        item.expected_outcome = payload.expected_outcome
    if payload.success_criteria is not None:
        item.success_criteria = payload.success_criteria
    if payload.actual_outcome is not None and payload.actual_outcome != item.actual_outcome:
        _record_history(
            db,
            org_id=org.id,
            target_kind="timeline_item",
            target_id=item.id,
            event_type="outcome_updated",
            actor=auth,
            field_name="actualOutcome",
            previous_value=item.actual_outcome,
            new_value=payload.actual_outcome,
            reason=reason,
        )
        item.actual_outcome = payload.actual_outcome
    if payload.related_incident_id is not None:
        item.related_incident_id = payload.related_incident_id or None
    if payload.related_decision_id is not None:
        item.related_decision_id = payload.related_decision_id or None
    if payload.related_finding_id is not None:
        item.related_finding_id = payload.related_finding_id or None

    db.commit()
    return get_timeline_item(db, auth=auth, organization_id=org.id, item_id=item.id)


def review_timeline_suggestion(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    item_id: str,
    payload: TimelineSuggestionReviewRequest,
) -> TimelineEntrySchema:
    org = require_organization(db, auth=auth, organization_id=organization_id, allowed_roles={"owner", "admin", "member"})
    _require_admin(auth, org.id, f"{payload.decision} an AI timeline suggestion")

    item = db.scalar(select(TimelineItem).where(TimelineItem.organization_id == org.id, TimelineItem.id == item_id))
    if item is None:
        raise LookupError("Timeline item not found.")

    prev_review = item.review_state
    if payload.title is not None:
        item.title = payload.title
    if payload.item_kind is not None:
        item.item_kind = payload.item_kind
    if payload.initiative_id is not None:
        if payload.initiative_id:
            if db.scalar(select(Initiative.id).where(Initiative.organization_id == org.id, Initiative.id == payload.initiative_id)) is None:
                raise LookupError("Referenced initiative not found.")
        item.initiative_id = payload.initiative_id or None
    if payload.planned_start is not None or payload.planned_end is not None:
        p_start = _parse_dt(payload.planned_start, field_label="plannedStart") if payload.planned_start is not None else item.planned_start
        p_end = _parse_dt(payload.planned_end, field_label="plannedEnd") if payload.planned_end is not None else item.planned_end
        _validate_range(p_start, p_end, label="Planned")
        item.planned_start = p_start
        item.planned_end = p_end
    if payload.date_precision is not None:
        item.date_precision = payload.date_precision
    if payload.period_label is not None:
        item.period_label = payload.period_label

    if payload.decision == "approve":
        item.review_state = "approved"
        if item.status in ("draft", "pending_approval"):
            item.status = "approved"
        if payload.assignments is not None:
            for existing in db.scalars(
                select(TimelineAssignment).where(
                    TimelineAssignment.organization_id == org.id,
                    TimelineAssignment.timeline_item_id == item.id,
                    TimelineAssignment.active.is_(True),
                )
            ):
                existing.active = False
                existing.ended_at = utc_now()
                existing.change_reason = "Confirmed during AI suggestion review"
            _create_assignments(db, org_id=org.id, actor=auth, assignments=payload.assignments, timeline_item_id=item.id)
        _create_assignments(
            db,
            org_id=org.id,
            actor=auth,
            assignments=[TimelineAssignmentInput(role="approved_by", assignee_user_id=auth.user.id)],
            timeline_item_id=item.id,
        )
        _record_history(
            db,
            org_id=org.id,
            target_kind="timeline_item",
            target_id=item.id,
            event_type="approved",
            actor=auth,
            field_name="reviewState",
            previous_value=prev_review,
            new_value="approved",
            reason=payload.note,
        )
    else:
        item.review_state = "rejected"
        _record_history(
            db,
            org_id=org.id,
            target_kind="timeline_item",
            target_id=item.id,
            event_type="rejected",
            actor=auth,
            field_name="reviewState",
            previous_value=prev_review,
            new_value="rejected",
            reason=payload.note,
        )

    db.commit()
    return get_timeline_item(db, auth=auth, organization_id=org.id, item_id=item.id)


def replace_assignment(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    item_id: str,
    payload: TimelineAssignmentReplaceRequest,
) -> TimelineEntrySchema:
    org = require_organization(db, auth=auth, organization_id=organization_id, allowed_roles={"owner", "admin", "member"})
    item = db.scalar(select(TimelineItem).where(TimelineItem.organization_id == org.id, TimelineItem.id == item_id))
    if item is None:
        raise LookupError("Timeline item not found.")

    if payload.role == "approved_by":
        _require_admin(auth, org.id, "assign the 'approved_by' role")

    now = utc_now()
    existing_rows = db.scalars(
        select(TimelineAssignment).where(
            TimelineAssignment.organization_id == org.id,
            TimelineAssignment.timeline_item_id == item.id,
            TimelineAssignment.role == payload.role,
            TimelineAssignment.active.is_(True),
        )
    ).all()

    prev_names: list[str] = []
    # Multiple simultaneous contributors are kept active unless replaced with exact reason/note
    if payload.role != "contributor":
        for old in existing_rows:
            old.active = False
            old.ended_at = now
            old.change_reason = (payload.reason or "").strip() or None
            prev_names.append(old.assignee_name)

    _create_assignments(
        db,
        org_id=org.id,
        actor=auth,
        assignments=[
            TimelineAssignmentInput(
                role=payload.role,
                assignee_user_id=payload.assignee_user_id,
                assignee_name=payload.assignee_name,
                team_name=payload.team_name,
                is_external_unverified=payload.is_external_unverified,
                change_reason=payload.reason,
            )
        ],
        timeline_item_id=item.id,
    )
    new_label = payload.team_name if payload.role == "responsible_team" else (payload.assignee_name or payload.assignee_user_id or "Member")
    if payload.assignee_user_id:
        user = db.scalar(select(User).where(User.id == payload.assignee_user_id))
        if user:
            new_label = user.full_name

    _record_history(
        db,
        org_id=org.id,
        target_kind="timeline_item",
        target_id=item.id,
        event_type="responsibility_changed",
        actor=auth,
        field_name=payload.role,
        previous_value=", ".join(prev_names) if prev_names else None,
        new_value=new_label,
        reason=payload.reason,
    )
    db.commit()
    return get_timeline_item(db, auth=auth, organization_id=org.id, item_id=item.id)


def add_dependency(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    item_id: str,
    payload: TimelineDependencyCreateRequest,
) -> TimelineDependencySchema:
    org = require_organization(db, auth=auth, organization_id=organization_id, allowed_roles={"owner", "admin", "member"})
    if item_id == payload.target_item_id:
        raise ValueError("A timeline item cannot depend on itself.")

    src = db.scalar(select(TimelineItem).where(TimelineItem.organization_id == org.id, TimelineItem.id == item_id))
    tgt = db.scalar(select(TimelineItem).where(TimelineItem.organization_id == org.id, TimelineItem.id == payload.target_item_id))
    if src is None or tgt is None:
        raise LookupError("Both timeline items must exist in this workspace.")

    existing = db.scalar(
        select(TimelineDependency).where(
            TimelineDependency.organization_id == org.id,
            TimelineDependency.source_item_id == item_id,
            TimelineDependency.target_item_id == payload.target_item_id,
            TimelineDependency.dependency_type == payload.dependency_type,
        )
    )
    if existing is not None:
        raise ValueError("This dependency already exists.")

    # Circular dependency check for ordered constraints ('depends_on' & 'blocks')
    if payload.dependency_type in ("depends_on", "blocks"):
        edges = db.scalars(
            select(TimelineDependency).where(
                TimelineDependency.organization_id == org.id,
                TimelineDependency.dependency_type.in_(("depends_on", "blocks")),
            )
        ).all()
        graph: dict[str, set[str]] = defaultdict(set)
        for e in edges:
            if e.dependency_type == "depends_on":
                graph[e.source_item_id].add(e.target_item_id)
            else:
                graph[e.target_item_id].add(e.source_item_id)

        start, goal = (item_id, payload.target_item_id) if payload.dependency_type == "depends_on" else (payload.target_item_id, item_id)
        # Adding edge start -> goal creates a cycle iff start is reachable from goal
        seen: set[str] = set()
        queue = deque([goal])
        while queue:
            cur = queue.popleft()
            if cur == start:
                raise ValueError("Adding this dependency would create a circular dependency.")
            for nxt in graph.get(cur, ()):
                if nxt not in seen:
                    seen.add(nxt)
                    queue.append(nxt)

    dep = TimelineDependency(
        id=f"tdep-{uuid4().hex[:12]}",
        organization_id=org.id,
        source_item_id=item_id,
        target_item_id=payload.target_item_id,
        dependency_type=payload.dependency_type,
        note=(payload.note or "").strip() or None,
        created_by_name=auth.user.full_name,
        created_at=utc_now(),
    )
    db.add(dep)
    _record_history(
        db,
        org_id=org.id,
        target_kind="timeline_item",
        target_id=item_id,
        event_type="dependency_changed",
        actor=auth,
        field_name=payload.dependency_type,
        previous_value=None,
        new_value=tgt.title,
        reason=payload.note,
    )
    db.commit()
    return TimelineDependencySchema(
        id=dep.id,
        source_item_id=dep.source_item_id,
        target_item_id=dep.target_item_id,
        source_title=src.title,
        target_title=tgt.title,
        dependency_type=dep.dependency_type,  # type: ignore[arg-type]
        note=dep.note,
        created_by_name=dep.created_by_name,
        created_at=_iso(dep.created_at) or "",
    )


def remove_dependency(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    dependency_id: str,
) -> None:
    org = require_organization(db, auth=auth, organization_id=organization_id, allowed_roles={"owner", "admin", "member"})
    dep = db.scalar(select(TimelineDependency).where(TimelineDependency.organization_id == org.id, TimelineDependency.id == dependency_id))
    if dep is None:
        raise LookupError("Dependency not found.")
    db.delete(dep)
    db.commit()


def get_timeline_item(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    item_id: str,
) -> TimelineEntrySchema:
    org = require_organization(db, auth=auth, organization_id=organization_id)
    item = db.scalar(select(TimelineItem).where(TimelineItem.organization_id == org.id, TimelineItem.id == item_id))
    if item is None:
        raise LookupError("Timeline item not found.")

    init_title = None
    if item.initiative_id:
        init_title = db.scalar(select(Initiative.title).where(Initiative.organization_id == org.id, Initiative.id == item.initiative_id))

    assignments = db.scalars(
        select(TimelineAssignment)
        .where(TimelineAssignment.organization_id == org.id, TimelineAssignment.timeline_item_id == item.id)
        .order_by(TimelineAssignment.active.desc(), TimelineAssignment.assigned_at.desc())
    ).all()
    dep_rows = db.scalars(
        select(TimelineDependency).where(
            TimelineDependency.organization_id == org.id,
            or_(TimelineDependency.source_item_id == item.id, TimelineDependency.target_item_id == item.id),
        )
    ).all()
    other_ids = {d.source_item_id for d in dep_rows} | {d.target_item_id for d in dep_rows}
    titles = (
        dict(db.execute(select(TimelineItem.id, TimelineItem.title).where(TimelineItem.organization_id == org.id, TimelineItem.id.in_(other_ids))).all())
        if other_ids
        else {}
    )
    deps = [
        TimelineDependencySchema(
            id=d.id,
            source_item_id=d.source_item_id,
            target_item_id=d.target_item_id,
            source_title=titles.get(d.source_item_id, d.source_item_id),
            target_title=titles.get(d.target_item_id, d.target_item_id),
            dependency_type=d.dependency_type,  # type: ignore[arg-type]
            note=d.note,
            created_by_name=d.created_by_name,
            created_at=_iso(d.created_at) or "",
        )
        for d in dep_rows
    ]
    history = db.scalars(
        select(TimelineHistory)
        .where(
            TimelineHistory.organization_id == org.id,
            TimelineHistory.target_kind == "timeline_item",
            TimelineHistory.target_id == item.id,
        )
        .order_by(TimelineHistory.occurred_at.desc(), TimelineHistory.id.desc())
    ).all()
    return _serialize_item_entry(
        item,
        initiative_title=init_title,
        assignments=assignments,
        dependencies=deps,
        history=history,
        now=utc_now(),
    )


def _project_historical_entries(db: Session, org_id: str) -> list[TimelineEntrySchema]:
    entries: list[TimelineEntrySchema] = []

    # 1. Historical Incidents (projected cleanly from existing Incidents table)
    reassessments_by_inc: dict[str, list[IncidentReassessment]] = defaultdict(list)
    for r in db.scalars(
        select(IncidentReassessment).where(IncidentReassessment.organization_id == org_id)
    ):
        reassessments_by_inc[r.incident_id].append(r)

    for inc in db.scalars(
        select(Incident).where(Incident.organization_id == org_id).order_by(Incident.occurred_at.desc()).limit(60)
    ):
        reassess = reassessments_by_inc.get(inc.id, [])
        latest_outcome = reassess[-1].new_explanation if reassess else None
        entries.append(
            TimelineEntrySchema(
                id=f"hist-inc:{inc.id}",
                side="history",
                entry_kind="incident",
                title=inc.title,
                description=inc.description,
                status="reassessed" if reassess else "historical_record",
                review_state="approved",
                origin="system",
                display_start=_iso(inc.occurred_at),
                display_end=_iso(inc.occurred_at),
                date_precision="exact",
                actual_outcome=latest_outcome,
                workstream="Historical Incidents",
                related_incident_id=inc.id,
                source_record_kind="incident",
                source_record_id=inc.id,
            )
        )

    # 2. Management Decisions (projected cleanly from Decision + DecisionVersion)
    dec_rows = db.execute(
        select(Decision, DecisionVersion, DecisionReview)
        .outerjoin(DecisionVersion, DecisionVersion.id == Decision.active_version_id)
        .outerjoin(
            DecisionReview,
            and_(
                DecisionReview.decision_id == Decision.id,
                DecisionReview.organization_id == Decision.organization_id,
            ),
        )
        .where(Decision.organization_id == org_id, Decision.archived_at.is_(None))
        .order_by(Decision.updated_at.desc())
        .limit(60)
    ).all()
    seen_dec: set[str] = set()
    for dec, ver, rev in dec_rows:
        if dec.id in seen_dec:
            continue
        seen_dec.add(dec.id)
        fields = (ver.fields if ver else None) or (rev.draft if rev else None) or {}
        title = str(fields.get("title") or f"Decision {dec.id}")
        rationale = str(fields.get("rationale") or "")
        owner = str(fields.get("owner") or "") or None
        dept = str(fields.get("department") or "") or None
        eff_raw = str(fields.get("effectiveDate") or "") or None
        eff_dt = None
        if eff_raw:
            try:
                eff_dt = _parse_dt(eff_raw, field_label="effectiveDate")
            except ValueError:
                eff_dt = None
        when = eff_dt or (ver.created_at if ver else None) or dec.created_at
        ev_refs: list[TimelineEvidenceRefSchema] = []
        if ver:
            for cit, src, chunk in db.execute(
                select(DecisionCitation, Source, SourceChunk)
                .outerjoin(Source, Source.id == DecisionCitation.source_id)
                .outerjoin(SourceChunk, SourceChunk.id == DecisionCitation.passage_id)
                .where(DecisionCitation.version_id == ver.id)
                .limit(4)
            ):
                loc = passage_locator(chunk) if chunk else None
                ev_refs.append(
                    TimelineEvidenceRefSchema(
                        source_id=cit.source_id,
                        source_chunk_id=cit.passage_id,
                        document_title=src.name if src else None,
                        quote=chunk.content[:280] if chunk else None,
                        locator=loc.model_dump() if loc else None,
                    )
                )
        entries.append(
            TimelineEntrySchema(
                id=f"hist-dec:{dec.id}",
                side="history",
                entry_kind="decision",
                title=title,
                description=rationale,
                status=dec.terminal_status or ("approved_decision" if ver else "draft_decision"),
                review_state="approved" if ver else "pending_review",
                origin="system",
                display_start=_iso(when),
                display_end=_iso(when),
                date_precision="exact",
                expected_outcome=str(fields.get("expectedOutcome") or "") or None,
                actual_outcome=str(fields.get("observedOutcome") or "") or None,
                owner_name=owner,
                team_name=dept,
                workstream=dept or "Management Decisions",
                related_decision_id=dec.id,
                source_record_kind="decision",
                source_record_id=dec.id,
                evidence_refs=ev_refs,
            )
        )

    # 3. Reviewed Findings (projected from MemoryInsight with source provenance)
    ev_by_ins: dict[str, list[TimelineEvidenceRefSchema]] = defaultdict(list)
    for ev, src, chunk in db.execute(
        select(InsightEvidence, Source, SourceChunk)
        .join(Source, Source.id == InsightEvidence.source_id)
        .outerjoin(SourceChunk, SourceChunk.id == InsightEvidence.source_chunk_id)
        .where(InsightEvidence.organization_id == org_id)
    ):
        loc = passage_locator(chunk) if chunk else None
        ev_by_ins[ev.insight_id].append(
            TimelineEvidenceRefSchema(
                source_id=src.id,
                source_chunk_id=chunk.id if chunk else None,
                document_title=src.name,
                quote=ev.excerpt or (chunk.content[:280] if chunk else None),
                locator=loc.model_dump() if loc else None,
            )
        )

    for ins in db.scalars(
        select(MemoryInsight)
        .where(MemoryInsight.organization_id == org_id, MemoryInsight.archived_at.is_(None))
        .order_by(MemoryInsight.created_at.desc())
        .limit(50)
    ):
        dept = str((ins.metadata_ or {}).get("department") or "").strip() or None
        entries.append(
            TimelineEntrySchema(
                id=f"hist-fnd:{ins.id}",
                side="history",
                entry_kind="finding",
                title=ins.title,
                description=ins.description,
                status=f"{ins.evidence_classification}_finding",
                review_state="approved" if ins.status == "reviewed" else "pending_review",
                origin="system",
                display_start=_iso(ins.created_at),
                display_end=_iso(ins.created_at),
                date_precision="exact",
                team_name=dept,
                workstream=dept or "Organizational Findings",
                related_finding_id=ins.id,
                source_record_kind="finding",
                source_record_id=ins.id,
                evidence_refs=ev_by_ins.get(ins.id, [])[:4],
            )
        )
    return entries


def _compute_execution_patterns(
    items: list[TimelineItem],
    assignments_by_item: dict[str, list[TimelineAssignment]],
    now: datetime,
) -> list[ExecutionPatternSchema]:
    patterns: list[ExecutionPatternSchema] = []
    approved_items = [i for i in items if i.review_state == "approved"]

    postponed = [i for i in approved_items if i.revised_end and i.planned_end and i.revised_end > i.planned_end]
    if postponed:
        patterns.append(
            ExecutionPatternSchema(
                pattern_key="postponed_targets",
                title="Repeated target revisions",
                detail=f"{len(postponed)} commitment(s) have revised target dates later than originally planned.",
                count=len(postponed),
            )
        )

    late_completed = [
        i for i in approved_items if i.status == "completed" and i.actual_end and i.planned_end and i.actual_end > i.planned_end
    ]
    if late_completed:
        patterns.append(
            ExecutionPatternSchema(
                pattern_key="late_completion",
                title="Schedule slippage against original plan",
                detail=f"{len(late_completed)} completed activity/milestone(s) finished after original target date.",
                count=len(late_completed),
            )
        )

    missing_outcome = [i for i in approved_items if i.status == "completed" and not (i.actual_outcome or "").strip()]
    if missing_outcome:
        patterns.append(
            ExecutionPatternSchema(
                pattern_key="missing_actual_outcome",
                title="Completed without documented outcome",
                detail=f"{len(missing_outcome)} completed commitment(s) lack a recorded actual outcome.",
                count=len(missing_outcome),
            )
        )

    reassigned = [
        i
        for i in items
        if sum(1 for a in assignments_by_item.get(i.id, []) if not a.active) >= 1
    ]
    if reassigned:
        patterns.append(
            ExecutionPatternSchema(
                pattern_key="responsibility_handoffs",
                title="Ownership or responsibility transfers",
                detail=f"{len(reassigned)} item(s) experienced responsibility reassignment.",
                count=len(reassigned),
            )
        )

    overdue_no_reason = [
        i
        for i in approved_items
        if _compute_delay_metrics(
            status=i.status,
            review_state=i.review_state,
            planned_end=i.planned_end,
            revised_end=i.revised_end,
            actual_end=i.actual_end,
            now=now,
        )[0]
        and not (i.delay_reason or i.revision_reason or "").strip()
    ]
    if overdue_no_reason:
        patterns.append(
            ExecutionPatternSchema(
                pattern_key="unexplained_delays",
                title="Overdue commitments without recorded delay reason",
                detail=f"{len(overdue_no_reason)} overdue item(s) have no recorded explanation yet.",
                count=len(overdue_no_reason),
            )
        )

    return patterns


def list_timeline_feed(
    db: Session,
    *,
    auth: AuthContext,
    organization_id: str,
    side: str = "all",
    entry_kind: str = "",
    summary_filter: SummaryFilter = "all",
    initiative_id: str = "",
    status: str = "",
    priority: str = "",
    activity_type: str = "",
    team: str = "",
    owner_user_id: str = "",
    incident_id: str = "",
    decision_id: str = "",
    q: str = "",
    start_date: str | None = None,
    end_date: str | None = None,
    limit: int = 120,
) -> TimelineFeedResponse:
    org = require_organization(db, auth=auth, organization_id=organization_id)
    now = utc_now()
    range_start = _parse_dt(start_date, field_label="startDate")
    range_end = _parse_dt(end_date, field_label="endDate")

    initiatives_rows = db.scalars(
        select(Initiative)
        .where(Initiative.organization_id == org.id)
        .order_by(Initiative.planned_end.asc().nulls_last(), Initiative.created_at.desc())
    ).all()
    all_items = db.scalars(
        select(TimelineItem)
        .where(TimelineItem.organization_id == org.id)
        .order_by(TimelineItem.planned_start.asc().nulls_last(), TimelineItem.created_at.desc())
    ).all()

    all_assignments = db.scalars(
        select(TimelineAssignment)
        .where(TimelineAssignment.organization_id == org.id)
        .order_by(TimelineAssignment.active.desc(), TimelineAssignment.assigned_at.desc())
    ).all()
    assn_by_item: dict[str, list[TimelineAssignment]] = defaultdict(list)
    assn_by_init: dict[str, list[TimelineAssignment]] = defaultdict(list)
    for a in all_assignments:
        if a.timeline_item_id:
            assn_by_item[a.timeline_item_id].append(a)
        if a.initiative_id:
            assn_by_init[a.initiative_id].append(a)

    all_deps = db.scalars(select(TimelineDependency).where(TimelineDependency.organization_id == org.id)).all()
    title_by_item = {it.id: it.title for it in all_items}
    dep_schemas: list[TimelineDependencySchema] = []
    deps_by_item: dict[str, list[TimelineDependencySchema]] = defaultdict(list)
    for d in all_deps:
        ds = TimelineDependencySchema(
            id=d.id,
            source_item_id=d.source_item_id,
            target_item_id=d.target_item_id,
            source_title=title_by_item.get(d.source_item_id, d.source_item_id),
            target_title=title_by_item.get(d.target_item_id, d.target_item_id),
            dependency_type=d.dependency_type,  # type: ignore[arg-type]
            note=d.note,
            created_by_name=d.created_by_name,
            created_at=_iso(d.created_at) or "",
        )
        dep_schemas.append(ds)
        deps_by_item[d.source_item_id].append(ds)
        deps_by_item[d.target_item_id].append(ds)

    all_hist = db.scalars(
        select(TimelineHistory)
        .where(TimelineHistory.organization_id == org.id)
        .order_by(TimelineHistory.occurred_at.desc(), TimelineHistory.id.desc())
    ).all()
    hist_by_item: dict[str, list[TimelineHistory]] = defaultdict(list)
    hist_by_init: dict[str, list[TimelineHistory]] = defaultdict(list)
    for h in all_hist:
        if h.target_kind == "timeline_item":
            hist_by_item[h.target_id].append(h)
        else:
            hist_by_init[h.target_id].append(h)

    init_titles = {it.id: it.title for it in initiatives_rows}
    items_by_init: dict[str, list[TimelineItem]] = defaultdict(list)
    for item in all_items:
        if item.initiative_id:
            items_by_init[item.initiative_id].append(item)

    initiatives = [
        _serialize_initiative(
            init,
            items=items_by_init.get(init.id, []),
            assignments=assn_by_init.get(init.id, []),
            history=hist_by_init.get(init.id, []),
            now=now,
        )
        for init in initiatives_rows
    ]

    exec_entries = [
        _serialize_item_entry(
            it,
            initiative_title=init_titles.get(it.initiative_id) if it.initiative_id else None,
            assignments=assn_by_item.get(it.id, []),
            dependencies=deps_by_item.get(it.id, []),
            history=hist_by_item.get(it.id, []),
            now=now,
        )
        for it in all_items
    ]
    hist_entries = _project_historical_entries(db, org.id)

    # Workspace overview summary counts from authoritative records
    upcoming_cnt = 0
    in_progress_cnt = 0
    overdue_cnt = 0
    at_risk_cnt = 0
    completed_cnt = 0
    pending_cnt = 0
    for e in exec_entries:
        if e.review_state == "pending_review":
            pending_cnt += 1
            continue
        if e.review_state == "rejected" or e.status == "cancelled":
            continue
        if e.status == "completed":
            completed_cnt += 1
        elif e.is_overdue:
            overdue_cnt += 1
        if e.status == "at_risk":
            at_risk_cnt += 1
        if e.status == "in_progress":
            in_progress_cnt += 1
        elif e.status in ("planned", "approved") and not e.is_overdue:
            upcoming_cnt += 1

    overview = TimelineOverviewSchema(
        upcoming=upcoming_cnt,
        in_progress=in_progress_cnt,
        overdue=overdue_cnt,
        at_risk=at_risk_cnt,
        completed=completed_cnt,
        pending_review=pending_cnt,
        historical_events=len(hist_entries),
        total_initiatives=len(initiatives),
    )

    # Combine & apply server-side filters
    combined = exec_entries + hist_entries
    needle = q.strip().lower()

    def matches(entry: TimelineEntrySchema) -> bool:
        if side != "all" and entry.side != side:
            return False
        if entry_kind and entry.entry_kind != entry_kind:
            return False
        if initiative_id and entry.initiative_id != initiative_id:
            return False
        if status and entry.status != status:
            return False
        if priority and entry.priority != priority:
            return False
        if activity_type and entry.activity_type != activity_type:
            return False
        if team and (entry.team_name or "").lower() != team.strip().lower():
            return False
        if owner_user_id:
            has_user = any(a.active and a.assignee_user_id == owner_user_id for a in entry.assignments)
            if not has_user:
                return False
        if incident_id and entry.related_incident_id != incident_id:
            return False
        if decision_id and entry.related_decision_id != decision_id:
            return False
        if summary_filter != "all":
            if summary_filter == "pending_review" and entry.review_state != "pending_review":
                return False
            elif summary_filter == "completed" and entry.status != "completed":
                return False
            elif summary_filter == "overdue" and not entry.is_overdue:
                return False
            elif summary_filter == "at_risk" and entry.status != "at_risk":
                return False
            elif summary_filter == "in_progress" and entry.status != "in_progress":
                return False
            elif summary_filter == "upcoming" and not (
                entry.side == "execution"
                and entry.review_state == "approved"
                and entry.status in ("planned", "approved")
                and not entry.is_overdue
            ):
                return False
        if range_start or range_end:
            ds = _parse_dt(entry.display_start, field_label="displayStart") if entry.display_start else None
            de = _parse_dt(entry.display_end, field_label="displayEnd") if entry.display_end else ds
            if ds is not None or de is not None:
                eff_s = ds or de
                eff_e = de or ds
                if range_start and eff_e and eff_e < range_start:
                    return False
                if range_end and eff_s and eff_s > range_end:
                    return False
        if needle:
            haystack = " ".join(
                [
                    entry.title,
                    entry.description,
                    entry.initiative_title or "",
                    entry.owner_name or "",
                    entry.team_name or "",
                ]
            ).lower()
            if needle not in haystack:
                return False
        return True

    filtered = [e for e in combined if matches(e)]
    filtered.sort(
        key=lambda e: (
            e.display_start or "9999-12-31",
            0 if e.side == "execution" else 1,
            e.title.lower(),
        )
    )
    capped = max(1, min(limit, 300))
    return TimelineFeedResponse(
        overview=overview,
        patterns=_compute_execution_patterns(all_items, assn_by_item, now),
        entries=filtered[:capped],
        initiatives=initiatives,
        dependencies=dep_schemas,
        members=_resolve_workspace_members(db, org.id),
        total_entries=len(filtered),
        truncated=len(filtered) > capped,
    )
