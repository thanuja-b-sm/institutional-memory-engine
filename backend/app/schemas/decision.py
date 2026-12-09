"""Decision, incident and matching contracts."""

from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import AwareDatetime, Field, StringConstraints, model_validator

from app.schemas.base import CamelModel
from app.schemas.memory import EvidenceReferenceSchema

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=6000)]
RequiredText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=6000)]
PassageIds = Annotated[list[Annotated[int, Field(gt=0)]], Field(max_length=24)]
Outcome = Literal["approve", "revise", "reaffirm", "defer", "expire", "revoke"]
DecisionStatus = Literal["draft", "scheduled", "active", "expired", "revoked"]


class Identifier(CamelModel):
    kind: Literal["asset", "lot"]
    value: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


Identifiers = Annotated[list[Identifier], Field(max_length=12)]


class DecisionFields(CamelModel):
    title: Title
    rationale: LongText = ""
    assumptions: LongText = ""
    scope: LongText = ""
    authority: LongText = ""
    effective_date: date | None = None
    review_condition: LongText = ""
    identifiers: Identifiers = Field(default_factory=list)
    alternatives: LongText = ""
    owner: Annotated[str, StringConstraints(strip_whitespace=True, max_length=255)] = ""
    department: Annotated[str, StringConstraints(strip_whitespace=True, max_length=255)] = ""
    contributors: LongText = ""
    exclusions: LongText = ""
    expected_outcome: LongText = ""
    observed_outcome: LongText = ""
    review_date: date | None = None
    expiry_date: date | None = None


class DecisionFilters(CamelModel):
    offset: int = Field(default=0, ge=0)
    status: DecisionStatus | None = None
    review: Literal["open", "due"] | None = None
    missing_evidence: bool = False
    archived: bool = False
    owner: Annotated[str, StringConstraints(strip_whitespace=True, max_length=255)] = ""
    department: Annotated[str, StringConstraints(strip_whitespace=True, max_length=255)] = ""
    asset: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""
    lot: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""
    effective_from: date | None = None
    effective_to: date | None = None

    @model_validator(mode="after")
    def valid_range(self):
        if self.effective_from and self.effective_to and self.effective_from > self.effective_to:
            raise ValueError("Effective date range is reversed.")
        return self


class DecisionArchive(CamelModel):
    archived: bool


class ArchiveEvent(CamelModel):
    actor_name: str
    occurred_at: datetime
    archived: bool


class DecisionCreate(CamelModel):
    title: Title
    incident_id: str | None = Field(default=None, max_length=64)


class IncidentWrite(CamelModel):
    title: Title
    description: RequiredText
    occurred_at: AwareDatetime
    identifiers: Identifiers = Field(default_factory=list)
    passage_ids: PassageIds = Field(default_factory=list)


class ReviewOpen(CamelModel):
    incident_id: str | None = Field(default=None, max_length=64)


class ReviewDraft(CamelModel):
    revision: int = Field(ge=1)
    fields: DecisionFields
    passage_ids: PassageIds = Field(default_factory=list)


class ReviewSubmit(ReviewDraft):
    outcome: Outcome
    reason: RequiredText


class DecisionSummary(CamelModel):
    id: str
    title: str
    active_version: int | None
    has_open_review: bool
    updated_at: datetime
    status: DecisionStatus
    archived_at: datetime | None
    review_due: bool
    missing_evidence: bool


class IncidentSummary(CamelModel):
    id: str
    title: str
    occurred_at: datetime


class IncidentDetail(IncidentSummary):
    description: str
    identifiers: list[Identifier]
    evidence: list[EvidenceReferenceSchema]
    decisions: list[DecisionSummary]


class ReviewView(CamelModel):
    id: str
    revision: int
    incident_id: str | None
    base_version_id: str | None
    approved_version_id: str | None
    fields: DecisionFields
    evidence: list[EvidenceReferenceSchema]
    outcome: Outcome | None
    reason: str | None
    reviewer_name: str | None
    closed_at: datetime | None


class VersionView(CamelModel):
    id: str
    number: int
    fields: DecisionFields
    evidence: list[EvidenceReferenceSchema]


class DecisionDetail(DecisionSummary):
    open_review: ReviewView | None
    history: list[ReviewView]
    versions: list[VersionView]
    archive_history: list[ArchiveEvent]


class MatchRequest(CamelModel):
    question: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] = ""
    identifiers: Identifiers = Field(default_factory=list)
    decision_id: str | None = Field(default=None, max_length=64)
    incident_id: str | None = Field(default=None, max_length=64)
    source_ids: list[Annotated[str, StringConstraints(min_length=1, max_length=64)]] | None = Field(
        default=None, min_length=1, max_length=8,
    )

    @model_validator(mode="after")
    def needs_context(self):
        if not (self.question or self.identifiers or self.decision_id or self.incident_id):
            raise ValueError("Enter a search term or select a record.")
        return self


class RelatedRecord(CamelModel):
    id: str
    title: str
    reason: Literal["linked", "identifier", "text"]


class MatchResult(CamelModel):
    decisions: list[RelatedRecord]
    incidents: list[RelatedRecord]
    passages: list[EvidenceReferenceSchema]
    retrieval: Literal["keyword", "indexing", "hybrid"] = "keyword"


class AuditPacketWorkspace(CamelModel):
    id: str
    name: str


class AuditPacketIncident(CamelModel):
    id: str
    title: str
    occurred_at: datetime


class AuditPacketVersion(VersionView):
    is_active: bool
    created_at: datetime


class AuditPacketReview(CamelModel):
    id: str
    revision: int
    status: Literal["open", "closed"]
    outcome: Outcome | None
    outcome_label: str
    reason: str | None
    reviewer_name: str | None
    created_at: datetime
    closed_at: datetime | None
    base_version_number: int | None
    approved_version_number: int | None
    incident: AuditPacketIncident | None
    fields: DecisionFields
    evidence: list[EvidenceReferenceSchema]


class AuditPacket(CamelModel):
    packet_version: Literal["1.0"] = "1.0"
    generated_at: datetime
    workspace: AuditPacketWorkspace
    decision: DecisionSummary
    active_version: AuditPacketVersion | None
    versions: list[AuditPacketVersion]
    timeline: list[AuditPacketReview]
    open_review: AuditPacketReview | None
