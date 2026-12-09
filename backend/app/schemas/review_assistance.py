"""Gemini preview, consent, and constrained comparison contracts."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, model_validator

from app.schemas.base import CamelModel
from app.schemas.memory import EvidenceReferenceSchema

NonBlank = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1800)]
PositiveId = Annotated[int, Field(gt=0)]


class ReviewProvider(CamelModel):
    provider: Literal["google", "openrouter"]
    configured: bool
    enabled: bool
    approved_at: datetime | None


class ProviderChange(CamelModel):
    enabled: bool
    terms_confirmed: bool = False


class PreviewRequest(CamelModel):
    passage_ids: list[PositiveId] = Field(min_length=1, max_length=8)

    @model_validator(mode="after")
    def unique_passages(self):
        if len(set(self.passage_ids)) != len(self.passage_ids):
            raise ValueError("Select distinct evidence passages.")
        return self


class ComparisonContext(CamelModel):
    title: str
    rationale: str
    assumptions: str
    scope: str


class PreviewPassage(CamelModel):
    label: str
    excerpt: str
    reference: EvidenceReferenceSchema


class Preview(CamelModel):
    request_id: str
    model: str
    expires_at: datetime
    context: ComparisonContext
    passages: list[PreviewPassage]


class GenerateRequest(CamelModel):
    request_id: Annotated[str, StringConstraints(min_length=36, max_length=36)]


class ModelCitation(CamelModel):
    label: Annotated[str, StringConstraints(pattern=r"^P[1-8]$")]
    quote: NonBlank


class ComparisonFinding(CamelModel):
    kind: Literal["supports", "challenges", "conflict"]
    statement: NonBlank
    citations: list[ModelCitation] = Field(min_length=1, max_length=8)


class GeminiAnswer(CamelModel):
    status: Literal["comparison", "insufficient_evidence"]
    findings: list[ComparisonFinding] = Field(max_length=12)
    gaps: list[NonBlank] = Field(max_length=8)

    @model_validator(mode="after")
    def consistent(self):
        if self.status == "comparison" and not self.findings:
            raise ValueError("A comparison must contain a supported finding.")
        if self.status == "insufficient_evidence" and (self.findings or not self.gaps):
            raise ValueError("Insufficient evidence must identify a gap.")
        return self


class VerifiedCitation(CamelModel):
    quote: str
    reference: EvidenceReferenceSchema


class VerifiedFinding(ComparisonFinding):
    citations: list[VerifiedCitation]


class ComparisonResult(CamelModel):
    status: Literal["comparison", "insufficient_evidence"]
    findings: list[VerifiedFinding]
    gaps: list[str]
