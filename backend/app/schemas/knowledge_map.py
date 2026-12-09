"""Pydantic schemas for the Organizational Knowledge Map and Institutional Learning."""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, StringConstraints

from app.schemas.base import CamelModel
from app.schemas.memory import PassageLocator

NonBlankShort = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
NonBlankLong = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
OptionalLong = Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)]

KnowledgeNodeKind = Literal[
    "incident",
    "finding",
    "decision",
    "cause_hypothesis",
    "source",
    "passage",
    "department",
    "responsibility",
    "action",
    "outcome",
    "reassessment",
]

KnowledgeRelationshipType = Literal[
    "INCIDENT_SIMILAR_TO",
    "SUPPORTED_BY",
    "CONTRADICTED_BY",
    "POSSIBLY_CAUSED_BY",
    "CAUSED_BY",
    "ADDRESSED_BY",
    "JUSTIFIED_BY",
    "RESPONSIBLE_FOR",
    "OWNED_BY",
    "RESULTED_IN",
    "SUPERSEDES",
    "RELATED_TO",
]

EpistemicCategory = Literal["observed_fact", "hypothesis", "confirmed_explanation"]
EdgeReviewStatus = Literal["pending_review", "approved", "rejected", "superseded"]
HypothesisStatus = Literal["under_investigation", "supported", "rejected", "inconclusive", "superseded"]
EvidenceRole = Literal["supports", "challenges", "contextual"]


# ---------------------------------------------------------------------------
# Strict LLM Structured Output Contracts (no Unions/dicts for strict json_schema)
# ---------------------------------------------------------------------------


class ModelEvidenceCitation(BaseModel):
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32)]
    quote: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1800)]


class ModelSimilarIncident(BaseModel):
    incident_label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32)]
    similarities: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=600)]] = Field(max_length=8)
    differences: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=600)]] = Field(max_length=8)
    citations: list[ModelEvidenceCitation] = Field(min_length=1, max_length=8)


class ModelCauseAssessment(BaseModel):
    title: NonBlankShort
    explanation: NonBlankLong
    epistemic_category: Literal["observed_fact", "hypothesis", "confirmed_explanation"]
    previously_identified: bool
    supporting_citations: list[ModelEvidenceCitation] = Field(max_length=8)
    contradicting_citations: list[ModelEvidenceCitation] = Field(max_length=8)
    uncertainty_note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)]


class ModelHistoricalDecisionEffect(BaseModel):
    decision_label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32)]
    decision_title: NonBlankShort
    corrective_actions: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]] = Field(max_length=6)
    addressed_issue: Literal["yes", "partially", "no", "unknown"]
    assessment: NonBlankLong
    citations: list[ModelEvidenceCitation] = Field(min_length=1, max_length=8)


class ModelProposedRelationship(BaseModel):
    source_label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
    target_label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
    relationship_type: KnowledgeRelationshipType
    epistemic_category: Literal["observed_fact", "hypothesis"]
    rationale: NonBlankLong
    supporting_citations: list[ModelEvidenceCitation] = Field(max_length=6)
    contradicting_citations: list[ModelEvidenceCitation] = Field(max_length=6)


class ModelIncidentComparison(BaseModel):
    status: Literal["comparison", "insufficient_evidence"]
    incident_summary: NonBlankLong
    similar_incidents: list[ModelSimilarIncident] = Field(max_length=6)
    previously_identified_causes: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]] = Field(max_length=10)
    potential_causes: list[ModelCauseAssessment] = Field(max_length=8)
    previous_decisions: list[ModelHistoricalDecisionEffect] = Field(max_length=8)
    responsible_teams: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]] = Field(max_length=8)
    remaining_unknowns: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=600)]] = Field(max_length=10)
    suggested_questions: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=600)]] = Field(max_length=10)
    proposed_relationships: list[ModelProposedRelationship] = Field(max_length=16)


# ---------------------------------------------------------------------------
# API Contracts
# ---------------------------------------------------------------------------


class EdgeEvidenceInput(CamelModel):
    evidence_role: EvidenceRole = "supports"
    source_id: str | None = Field(default=None, max_length=64)
    source_chunk_id: int | None = Field(default=None, gt=0)
    incident_id: str | None = Field(default=None, max_length=64)
    decision_version_id: str | None = Field(default=None, max_length=64)
    quote: OptionalLong = None


class KnowledgeEdgeEvidenceSchema(CamelModel):
    id: int
    evidence_role: EvidenceRole
    source_id: str | None = None
    source_chunk_id: int | None = None
    incident_id: str | None = None
    decision_version_id: str | None = None
    quote: str | None = None
    document_title: str | None = None
    locator: PassageLocator | None = None
    page_number: int | None = None


class KnowledgeNodeSchema(CamelModel):
    key: str
    kind: KnowledgeNodeKind
    id: str
    label: str
    subtitle: str | None = None
    description: str | None = None
    epistemic_category: EpistemicCategory
    status: str | None = None
    occurred_at: str | None = None
    department: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)
    has_more: bool = False


class KnowledgeEdgeSchema(CamelModel):
    id: str
    source_key: str
    source_kind: KnowledgeNodeKind
    source_id: str
    target_key: str
    target_kind: KnowledgeNodeKind
    target_id: str
    relationship_type: KnowledgeRelationshipType
    epistemic_category: EpistemicCategory
    review_status: EdgeReviewStatus
    hypothesis_status: HypothesisStatus | None = None
    confidence: float | None = None
    rationale: str | None = None
    origin: Literal["system", "ai", "human"]
    analysis_id: str | None = None
    supersedes_edge_id: str | None = None
    reviewed_by_name: str | None = None
    reviewed_at: str | None = None
    review_note: str | None = None
    evidence: list[KnowledgeEdgeEvidenceSchema] = Field(default_factory=list)


class KnowledgeGraphResponse(CamelModel):
    focal_key: str | None = None
    nodes: list[KnowledgeNodeSchema]
    edges: list[KnowledgeEdgeSchema]
    truncated: bool = False
    total_matching_nodes: int = 0


class IncidentAnalysisRequest(CamelModel):
    force: bool = False


class IncidentAnalysisSchema(CamelModel):
    id: str
    incident_id: str
    status: Literal["running", "completed", "partial", "failed"]
    provider: str
    model: str
    prompt_version: str
    summary: str | None = None
    analysis_data: dict[str, Any] = Field(default_factory=dict)
    error_message: str | None = None
    started_at: str
    completed_at: str | None = None


class EdgeReviewRequest(CamelModel):
    decision: Literal["approve", "reject", "supersede"]
    hypothesis_status: HypothesisStatus | None = None
    epistemic_category: EpistemicCategory | None = None
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] = ""


class ManualEdgeCreateRequest(CamelModel):
    source_kind: KnowledgeNodeKind
    source_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
    target_kind: KnowledgeNodeKind
    target_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
    relationship_type: KnowledgeRelationshipType
    epistemic_category: EpistemicCategory = "hypothesis"
    hypothesis_status: HypothesisStatus | None = None
    rationale: OptionalLong = None
    evidence: list[EdgeEvidenceInput] = Field(default_factory=list, max_length=12)


class CauseHypothesisCreateRequest(CamelModel):
    title: NonBlankShort
    description: NonBlankLong
    incident_id: str | None = Field(default=None, max_length=64)
    department: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] | None = None
    epistemic_category: Literal["hypothesis", "confirmed_explanation"] = "hypothesis"
    assessment_status: HypothesisStatus = "under_investigation"
    evidence: list[EdgeEvidenceInput] = Field(default_factory=list, max_length=12)


class CauseHypothesisReviewRequest(CamelModel):
    assessment_status: HypothesisStatus
    epistemic_category: Literal["hypothesis", "confirmed_explanation"] | None = None
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] = ""
    evidence: list[EdgeEvidenceInput] = Field(default_factory=list, max_length=12)


class IncidentReassessmentCreateRequest(CamelModel):
    cause_entity_id: str | None = Field(default=None, max_length=64)
    previous_explanation: OptionalLong = None
    new_explanation: NonBlankLong
    epistemic_category: Literal["hypothesis", "confirmed_explanation"] = "hypothesis"
    assessment_status: HypothesisStatus = "supported"
    rationale: NonBlankLong
    supersedes_reassessment_id: str | None = Field(default=None, max_length=64)
    supersedes_edge_id: str | None = Field(default=None, max_length=64)
    evidence: list[EdgeEvidenceInput] = Field(default_factory=list, max_length=12)


class IncidentReassessmentSchema(CamelModel):
    id: str
    incident_id: str
    supersedes_reassessment_id: str | None = None
    cause_entity_id: str | None = None
    previous_explanation: str | None = None
    new_explanation: str
    epistemic_category: Literal["hypothesis", "confirmed_explanation"]
    assessment_status: HypothesisStatus
    rationale: str
    evidence_refs: list[dict[str, Any]] = Field(default_factory=list)
    approved_by_name: str
    approved_at: str


class KnowledgeReviewEventSchema(CamelModel):
    id: int
    target_kind: Literal["edge", "cause_hypothesis"]
    target_id: str
    action: str
    previous_status: str | None = None
    new_status: str
    note: str | None = None
    actor_name: str
    occurred_at: str


class IncidentKnowledgeDetailSchema(CamelModel):
    incident_id: str
    latest_analysis: IncidentAnalysisSchema | None = None
    reassessments: list[IncidentReassessmentSchema] = Field(default_factory=list)
    edges: list[KnowledgeEdgeSchema] = Field(default_factory=list)
    review_events: list[KnowledgeReviewEventSchema] = Field(default_factory=list)


class ModelWorkspaceEntity(BaseModel):
    key_label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
    kind: Literal[
        "incident",
        "decision",
        "cause_hypothesis",
        "department",
        "responsibility",
        "action",
        "outcome",
    ]
    title: NonBlankShort
    description: NonBlankLong
    occurred_date: Annotated[str, StringConstraints(strip_whitespace=True, max_length=32)]
    epistemic_category: Literal["observed_fact", "hypothesis"]
    citations: list[ModelEvidenceCitation] = Field(min_length=1, max_length=4)


class ModelWorkspaceRelationship(BaseModel):
    source_label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
    target_label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
    relationship_type: KnowledgeRelationshipType
    epistemic_category: Literal["observed_fact", "hypothesis"]
    rationale: NonBlankLong
    citations: list[ModelEvidenceCitation] = Field(min_length=1, max_length=4)


class ModelWorkspaceKnowledgeExtraction(BaseModel):
    summary: NonBlankLong
    entities: list[ModelWorkspaceEntity] = Field(max_length=20)
    relationships: list[ModelWorkspaceRelationship] = Field(max_length=28)


class KnowledgeExtractionResultSchema(CamelModel):
    summary: str
    model: str
    created_entities: int
    proposed_edges: int
    omitted_items: int
