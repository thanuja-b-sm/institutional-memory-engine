"""The comparison contract and the narrower shape accepted from Gemini."""

from typing import Annotated, Literal

from pydantic import ConfigDict, Field, StringConstraints, model_validator

from app.schemas.base import CamelModel
from app.schemas.memory import EvidenceReferenceSchema

Stage = Literal["recommended", "implemented", "later_finding"]
STAGES: tuple[Stage, ...] = ("recommended", "implemented", "later_finding")
Outcome = Literal["comparison", "insufficient_evidence"]
SourceID = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]


class ComparisonRequest(CamelModel):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)]
    source_ids: list[SourceID] = Field(min_length=1, max_length=8)
    organization_id: SourceID | None = None
    mode: Literal["find", "compare"] = "find"


class DraftStage(CamelModel):
    model_config = ConfigDict(extra="forbid")

    stage: Stage
    claim: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=400)] | None
    chunk_ids: list[Annotated[int, Field(strict=True, gt=0)]] = Field(max_length=3)

    @model_validator(mode="after")
    def check_citations(self) -> "DraftStage":
        if (self.claim is None) != (not self.chunk_ids):
            raise ValueError("Each claim needs a citation. Missing claims cannot have citations.")
        if len(set(self.chunk_ids)) != len(self.chunk_ids):
            raise ValueError("Repeated citation.")
        return self


class DraftComparison(CamelModel):
    model_config = ConfigDict(extra="forbid")

    outcome: Outcome
    stages: list[DraftStage] = Field(min_length=3, max_length=3)

    @model_validator(mode="after")
    def check_stages(self) -> "DraftComparison":
        if {item.stage for item in self.stages} != set(STAGES):
            raise ValueError("Use each comparison stage exactly once.")
        complete = all(item.claim is not None for item in self.stages)
        if complete != (self.outcome == "comparison"):
            raise ValueError("Outcome does not match the available evidence.")
        return self


class ComparisonStage(CamelModel):
    stage: Stage
    claim: str | None
    citations: list[EvidenceReferenceSchema]


class ComparisonResponse(CamelModel):
    outcome: Literal["passages", "comparison", "insufficient_evidence"]
    passages: list[EvidenceReferenceSchema]
    stages: list[ComparisonStage] = Field(default_factory=list)
    can_compare: bool
