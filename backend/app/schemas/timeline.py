"""Pydantic schemas for Organizational Timeline, Initiatives, Accountability, and AI Extraction."""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, StringConstraints

from app.schemas.base import CamelModel

NonBlankShort = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
OptionalLong = Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)]

TimelineItemKind = Literal["activity", "milestone", "review", "outcome", "deadline", "event"]
TimelineEntryKind = Literal[
    "activity",
    "milestone",
    "review",
    "outcome",
    "deadline",
    "event",
    "incident",
    "decision",
    "finding",
]
TimelineSide = Literal["history", "execution"]
TimelinePriority = Literal["low", "medium", "high", "critical"]
TimelineStatus = Literal[
    "draft",
    "pending_approval",
    "approved",
    "planned",
    "in_progress",
    "at_risk",
    "blocked",
    "on_hold",
    "completed",
    "cancelled",
]
TimelineReviewState = Literal["pending_review", "approved", "rejected"]
DatePrecision = Literal["exact", "month", "quarter", "year", "approximate", "unknown"]
ResponsibilityRole = Literal[
    "planned_by",
    "approved_by",
    "accountable_owner",
    "responsible_person",
    "responsible_team",
    "execution_lead",
    "contributor",
]
DependencyType = Literal["depends_on", "blocks", "related_to"]
SummaryFilter = Literal["all", "upcoming", "in_progress", "overdue", "at_risk", "completed", "pending_review"]


class TimelineEvidenceRefSchema(CamelModel):
    source_id: str | None = None
    source_chunk_id: int | None = None
    document_title: str | None = None
    quote: str | None = None
    locator: dict[str, Any] | None = None


class RelatedRecordLinkSchema(CamelModel):
    kind: Literal["incident", "decision", "finding"]
    id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
    title: str | None = None


class TimelineAssignmentInput(CamelModel):
    role: ResponsibilityRole
    assignee_user_id: str | None = Field(default=None, max_length=64)
    assignee_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)] | None = None
    team_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] | None = None
    is_external_unverified: bool = False
    change_reason: OptionalLong | None = None


class TimelineAssignmentSchema(CamelModel):
    id: str
    role: ResponsibilityRole
    assignee_user_id: str | None = None
    assignee_name: str
    team_name: str | None = None
    is_external_unverified: bool
    active: bool
    assigned_by_name: str
    assigned_at: str
    ended_at: str | None = None
    change_reason: str | None = None


class TimelineDependencyCreateRequest(CamelModel):
    target_item_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
    dependency_type: DependencyType = "depends_on"
    note: OptionalLong | None = None


class TimelineDependencySchema(CamelModel):
    id: str
    source_item_id: str
    target_item_id: str
    source_title: str = ""
    target_title: str = ""
    dependency_type: DependencyType
    note: str | None = None
    created_by_name: str
    created_at: str


class TimelineHistorySchema(CamelModel):
    id: int
    target_kind: Literal["initiative", "timeline_item"]
    target_id: str
    event_type: str
    field_name: str | None = None
    previous_value: str | None = None
    new_value: str | None = None
    reason: str | None = None
    actor_name: str
    occurred_at: str


class InitiativeCreateRequest(CamelModel):
    title: NonBlankShort
    description: OptionalLong = ""
    objectives: OptionalLong = ""
    priority: TimelinePriority = "medium"
    status: TimelineStatus = "planned"
    planned_start: str | None = None
    planned_end: str | None = None
    date_precision: DatePrecision = "exact"
    period_label: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] | None = None
    expected_outcome: OptionalLong = ""
    owner_user_id: str | None = Field(default=None, max_length=64)
    owner_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=255)] | None = None
    teams: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]] = Field(default_factory=list, max_length=20)
    related_records: list[RelatedRecordLinkSchema] = Field(default_factory=list, max_length=30)
    evidence_refs: list[TimelineEvidenceRefSchema] = Field(default_factory=list, max_length=20)


class InitiativeUpdateRequest(CamelModel):
    title: NonBlankShort | None = None
    description: OptionalLong | None = None
    objectives: OptionalLong | None = None
    priority: TimelinePriority | None = None
    status: TimelineStatus | None = None
    revised_end: str | None = None
    actual_start: str | None = None
    actual_end: str | None = None
    date_precision: DatePrecision | None = None
    period_label: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] | None = None
    delay_reason: OptionalLong | None = None
    expected_outcome: OptionalLong | None = None
    actual_outcome: OptionalLong | None = None
    owner_user_id: str | None = Field(default=None, max_length=64)
    owner_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=255)] | None = None
    teams: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]] | None = None
    related_records: list[RelatedRecordLinkSchema] | None = None
    change_reason: OptionalLong | None = None


class InitiativeSchema(CamelModel):
    id: str
    title: str
    description: str
    objectives: str
    priority: TimelinePriority
    status: TimelineStatus
    review_state: TimelineReviewState
    origin: Literal["human", "ai"]
    planned_start: str | None = None
    planned_end: str | None = None
    revised_end: str | None = None
    actual_start: str | None = None
    actual_end: str | None = None
    date_precision: DatePrecision
    period_label: str | None = None
    delay_reason: str | None = None
    delay_days: int | None = None
    expected_outcome: str
    actual_outcome: str | None = None
    owner_user_id: str | None = None
    owner_name: str | None = None
    planned_by_name: str | None = None
    approved_by_name: str | None = None
    approved_at: str | None = None
    teams: list[str] = Field(default_factory=list)
    related_records: list[RelatedRecordLinkSchema] = Field(default_factory=list)
    evidence_refs: list[TimelineEvidenceRefSchema] = Field(default_factory=list)
    total_items: int = 0
    completed_items: int = 0
    overdue_items: int = 0
    progress_percent: int = 0
    assignments: list[TimelineAssignmentSchema] = Field(default_factory=list)
    history: list[TimelineHistorySchema] = Field(default_factory=list)


class TimelineItemCreateRequest(CamelModel):
    initiative_id: str | None = Field(default=None, max_length=64)
    item_kind: TimelineItemKind = "activity"
    activity_type: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)] = "general"
    title: NonBlankShort
    description: OptionalLong = ""
    priority: TimelinePriority = "medium"
    status: TimelineStatus = "planned"
    planned_start: str | None = None
    planned_end: str | None = None
    date_precision: DatePrecision = "exact"
    period_label: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] | None = None
    expected_outcome: OptionalLong = ""
    success_criteria: OptionalLong = ""
    related_incident_id: str | None = Field(default=None, max_length=64)
    related_decision_id: str | None = Field(default=None, max_length=64)
    related_finding_id: str | None = Field(default=None, max_length=64)
    assignments: list[TimelineAssignmentInput] = Field(default_factory=list, max_length=25)
    evidence_refs: list[TimelineEvidenceRefSchema] = Field(default_factory=list, max_length=20)


class TimelineItemUpdateRequest(CamelModel):
    initiative_id: str | None = Field(default=None, max_length=64)
    item_kind: TimelineItemKind | None = None
    activity_type: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)] | None = None
    title: NonBlankShort | None = None
    description: OptionalLong | None = None
    priority: TimelinePriority | None = None
    status: TimelineStatus | None = None
    planned_start: str | None = None
    planned_end: str | None = None
    revised_start: str | None = None
    revised_end: str | None = None
    revision_reason: OptionalLong | None = None
    actual_start: str | None = None
    actual_end: str | None = None
    date_precision: DatePrecision | None = None
    period_label: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] | None = None
    delay_reason: OptionalLong | None = None
    expected_outcome: OptionalLong | None = None
    success_criteria: OptionalLong | None = None
    actual_outcome: OptionalLong | None = None
    related_incident_id: str | None = Field(default=None, max_length=64)
    related_decision_id: str | None = Field(default=None, max_length=64)
    related_finding_id: str | None = Field(default=None, max_length=64)
    change_reason: OptionalLong | None = None


class TimelineSuggestionReviewRequest(CamelModel):
    decision: Literal["approve", "reject"]
    title: NonBlankShort | None = None
    item_kind: TimelineItemKind | None = None
    initiative_id: str | None = Field(default=None, max_length=64)
    planned_start: str | None = None
    planned_end: str | None = None
    date_precision: DatePrecision | None = None
    period_label: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] | None = None
    assignments: list[TimelineAssignmentInput] | None = None
    note: OptionalLong | None = None


class TimelineAssignmentReplaceRequest(CamelModel):
    role: ResponsibilityRole
    assignee_user_id: str | None = Field(default=None, max_length=64)
    assignee_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)] | None = None
    team_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] | None = None
    is_external_unverified: bool = False
    reason: OptionalLong | None = None


class TimelineOverviewSchema(CamelModel):
    upcoming: int
    in_progress: int
    overdue: int
    at_risk: int
    completed: int
    pending_review: int
    historical_events: int
    total_initiatives: int


class ExecutionPatternSchema(CamelModel):
    pattern_key: str
    title: str
    detail: str
    count: int


class TimelineMemberOptionSchema(CamelModel):
    user_id: str
    full_name: str
    role: str


class TimelineEntrySchema(CamelModel):
    id: str
    side: TimelineSide
    entry_kind: TimelineEntryKind
    title: str
    description: str
    initiative_id: str | None = None
    initiative_title: str | None = None
    activity_type: str | None = None
    priority: TimelinePriority | None = None
    status: str
    review_state: TimelineReviewState
    origin: Literal["human", "ai", "system"]
    planned_start: str | None = None
    planned_end: str | None = None
    revised_start: str | None = None
    revised_end: str | None = None
    revision_reason: str | None = None
    actual_start: str | None = None
    actual_end: str | None = None
    display_start: str | None = None
    display_end: str | None = None
    date_precision: DatePrecision
    period_label: str | None = None
    is_overdue: bool = False
    delay_days: int | None = None
    delay_reason: str | None = None
    expected_outcome: str | None = None
    success_criteria: str | None = None
    actual_outcome: str | None = None
    owner_name: str | None = None
    team_name: str | None = None
    workstream: str
    related_incident_id: str | None = None
    related_decision_id: str | None = None
    related_finding_id: str | None = None
    source_record_kind: Literal["incident", "decision", "finding"] | None = None
    source_record_id: str | None = None
    assignments: list[TimelineAssignmentSchema] = Field(default_factory=list)
    dependencies: list[TimelineDependencySchema] = Field(default_factory=list)
    evidence_refs: list[TimelineEvidenceRefSchema] = Field(default_factory=list)
    history: list[TimelineHistorySchema] = Field(default_factory=list)


class TimelineFeedResponse(CamelModel):
    overview: TimelineOverviewSchema
    patterns: list[ExecutionPatternSchema] = Field(default_factory=list)
    entries: list[TimelineEntrySchema] = Field(default_factory=list)
    initiatives: list[InitiativeSchema] = Field(default_factory=list)
    dependencies: list[TimelineDependencySchema] = Field(default_factory=list)
    members: list[TimelineMemberOptionSchema] = Field(default_factory=list)
    total_entries: int
    truncated: bool


class TimelineExtractionRequest(CamelModel):
    source_id: str | None = Field(default=None, max_length=64)
    incident_id: str | None = Field(default=None, max_length=64)
    decision_id: str | None = Field(default=None, max_length=64)


class TimelineExtractionResultSchema(CamelModel):
    summary: str
    model: str
    suggested_initiatives: int
    suggested_items: int
    historical_matches: int
    omitted_items: int
    created_suggestions: list[TimelineEntrySchema] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Strict LLM Structured Output Contracts (OpenRouter strict json_schema)
# ---------------------------------------------------------------------------


class ModelTimelineCitation(BaseModel):
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32)]
    quote: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1800)]


class ModelTimelineRoleHint(BaseModel):
    role: ResponsibilityRole
    person_or_team: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
    team_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)]


class ModelExtractedTimelineItem(BaseModel):
    key_label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32)]
    category: Literal[
        "historical_event",
        "proposed_activity",
        "approved_commitment",
        "in_progress_activity",
        "completed_activity",
        "cancelled_activity",
        "milestone",
        "review",
        "deadline",
        "outcome",
    ]
    item_kind: TimelineItemKind
    title: NonBlankShort
    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    activity_type: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
    priority: TimelinePriority
    planned_date: Annotated[str, StringConstraints(strip_whitespace=True, max_length=32)]
    actual_date: Annotated[str, StringConstraints(strip_whitespace=True, max_length=32)]
    date_precision: DatePrecision
    period_label: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)]
    expected_outcome: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)]
    initiative_title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=255)]
    role_hints: list[ModelTimelineRoleHint] = Field(max_length=8)
    depends_on_labels: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32)]] = Field(max_length=5)
    citations: list[ModelTimelineCitation] = Field(min_length=1, max_length=4)


class ModelWorkspaceTimelineExtraction(BaseModel):
    summary: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    items: list[ModelExtractedTimelineItem] = Field(max_length=24)
