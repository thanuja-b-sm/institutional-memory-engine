"""Request and response contracts for local evidence search."""

from typing import Annotated

from pydantic import Field, StringConstraints

from app.schemas.base import CamelModel
from app.schemas.memory import EvidenceReferenceSchema

SourceID = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]


class EvidenceSearchRequest(CamelModel):
    organization_id: SourceID | None = None
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)]
    source_ids: list[SourceID] = Field(min_length=1, max_length=8)


class EvidenceSearchResponse(CamelModel):
    passages: list[EvidenceReferenceSchema]
