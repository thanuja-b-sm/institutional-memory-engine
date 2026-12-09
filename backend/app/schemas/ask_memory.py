"""Search, preview and grounded answer contracts for Ask Memory."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, model_validator

from app.schemas.base import CamelModel
from app.schemas.decision import DecisionStatus
from app.schemas.memory import EvidenceReferenceSchema
from app.schemas.review_assistance import GenerateRequest, ModelCitation, NonBlank, PositiveId

Question = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
RecordId = Annotated[str, StringConstraints(min_length=1, max_length=64)]
DecisionField = Literal[
    "title", "rationale", "assumptions", "scope", "authority", "review_condition", "alternatives",
    "owner", "department", "contributors", "exclusions", "expected_outcome", "observed_outcome",
]
RecordKind = Literal["documents", "decisions", "incidents"]


class AskSearch(CamelModel):
    question: Question
    kinds: list[RecordKind] = Field(
        default_factory=lambda: ["documents", "decisions", "incidents"], min_length=1, max_length=3,
    )
    source_ids: list[RecordId] | None = Field(default=None, min_length=1, max_length=8)

    @model_validator(mode="after")
    def distinct_scope(self):
        if len(set(self.kinds)) != len(self.kinds):
            raise ValueError("Choose distinct evidence types.")
        if self.source_ids and ("documents" not in self.kinds or len(set(self.source_ids)) != len(self.source_ids)):
            raise ValueError("Choose distinct documents when searching document evidence.")
        return self


class PassageKey(CamelModel):
    kind: Literal["passage"]
    passage_id: PositiveId


class DecisionKey(CamelModel):
    kind: Literal["decision"]
    version_id: RecordId
    field: DecisionField


class IncidentKey(CamelModel):
    kind: Literal["incident"]
    incident_id: RecordId
    field: Literal["title", "description"]


EvidenceKey = Annotated[PassageKey | DecisionKey | IncidentKey, Field(discriminator="kind")]


class PassageEvidence(PassageKey):
    reference: EvidenceReferenceSchema


class DecisionEvidence(DecisionKey):
    decision_id: RecordId
    number: int
    title: str
    status: DecisionStatus


class IncidentEvidence(IncidentKey):
    title: str
    occurred_at: datetime


EvidenceLocation = Annotated[PassageEvidence | DecisionEvidence | IncidentEvidence, Field(discriminator="kind")]


class AskEvidence(CamelModel):
    location: EvidenceLocation
    excerpt: str


class AskMatches(CamelModel):
    documents: list[AskEvidence]
    decisions: list[AskEvidence]
    incidents: list[AskEvidence]
    retrieval: Literal["keyword", "indexing", "hybrid"]


class AskPreviewRequest(CamelModel):
    question: Question
    evidence: list[EvidenceKey] = Field(min_length=1, max_length=8)

    @model_validator(mode="after")
    def distinct_references(self):
        if len({item.model_dump_json() for item in self.evidence}) != len(self.evidence):
            raise ValueError("Select distinct excerpts.")
        return self


class AskLabeledEvidence(AskEvidence):
    label: str


class AskPreview(CamelModel):
    request_id: str
    model: str
    expires_at: datetime
    question: str
    evidence: list[AskLabeledEvidence]


class AskGenerate(GenerateRequest):
    question: Question


class AskClaim(CamelModel):
    statement: NonBlank
    citations: list[ModelCitation] = Field(min_length=1, max_length=8)


class ModelAnswer(CamelModel):
    status: Literal["answer", "insufficient_evidence"]
    claims: list[AskClaim] = Field(max_length=8)
    gaps: list[NonBlank] = Field(max_length=8)

    @model_validator(mode="after")
    def consistent(self):
        if self.status == "answer" and not self.claims:
            raise ValueError("An answer needs a cited claim.")
        if self.status == "insufficient_evidence" and (self.claims or not self.gaps):
            raise ValueError("Insufficient evidence needs a gap and no claims.")
        return self


class AskCitation(CamelModel):
    quote: str
    location: EvidenceLocation


class VerifiedClaim(CamelModel):
    statement: str
    citations: list[AskCitation]


class AskAnswer(CamelModel):
    status: Literal["answer", "insufficient_evidence"]
    claims: list[VerifiedClaim]
    gaps: list[str]
