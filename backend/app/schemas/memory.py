"""Canonical camelCase Pydantic schemas aligned with frontend TypeScript contracts."""

from typing import Annotated, Any, Literal

from pydantic import Field, StringConstraints

from app.schemas.base import CamelModel


class OrganizationSchema(CamelModel):
    """Organization workspace metadata."""

    id: str
    name: str
    subtitle: str
    disclaimer: str | None = None
    is_empty: bool | None = None
    region: str = ""


class LayoutHintSchema(CamelModel):
    """Deterministic canvas coordinates for Cytoscape preset layout."""

    x: float
    y: float


EvidenceClassificationLiteral = Literal[
    "documented_fact",
    "investigation_finding",
    "formal_recommendation",
    "documented_implementation",
    "analyst_synthesis",
    "unknown",
]


class EvidenceReferenceSchema(CamelModel):
    """Source citation anchor attached to an entity or relationship."""

    id: str
    source_id: str
    source_chunk_id: int | None = None
    document_code: str
    document_title: str
    page_number: int | None = None
    pdf_page: int | None = None
    verbatim: bool = False
    section: str | None = None
    heading: str | None = None
    excerpt: str
    evidence_classification: EvidenceClassificationLiteral = "unknown"
    publication_date: str | None = None
    captured_at: str


class EntitySchema(CamelModel):
    """Organizational knowledge graph node."""

    id: str
    code: str
    name: str
    type: str
    department: str
    description: str
    role: str | None = None
    status: str | None = None
    created_at: str
    updated_at: str
    metadata: dict[str, str] = Field(default_factory=dict)
    evidence_refs: list[EvidenceReferenceSchema] = Field(default_factory=list)
    layout_hint: LayoutHintSchema | None = None


class RelationshipSchema(CamelModel):
    """Directional knowledge graph edge with separate review and evidence states."""

    id: str
    source_id: str
    target_id: str
    source_entity_id: str
    target_entity_id: str
    type: str
    label: str
    description: str
    verified: bool
    review_status: Literal["proposed", "verified", "rejected"]
    evidence_status: Literal["supported", "missing", "unavailable"]
    confidence: float | None = None
    created_at: str
    metadata: dict[str, Any] = Field(default_factory=dict)
    evidence_ref: EvidenceReferenceSchema | None = None


class GraphResponse(CamelModel):
    """Knowledge graph node and edge collection."""

    entities: list[EntitySchema]
    relationships: list[RelationshipSchema]


class ConnectedEntityItem(CamelModel):
    """Directed relationship neighbor entry for EntityDetailResponse."""

    entity: EntitySchema
    relationship: RelationshipSchema
    direction: Literal["outgoing", "incoming"]


class EntityDetailResponse(CamelModel):
    """Entity detail view including 1-hop connections and supporting records."""

    entity: EntitySchema
    connected_entities: list[ConnectedEntityItem]
    related_decisions: list[EntitySchema]
    supporting_documents: list[EntitySchema]


class ExtractedEntityPreviewSchema(CamelModel):
    """Entity extraction preview metadata attached to a source."""

    code: str
    name: str
    type: str
    department: str
    matched_entity_id: str | None = None


class ProposedRelationshipPreviewSchema(CamelModel):
    """Proposed relationship preview metadata attached to a source."""

    source_code: str
    relation_type: str
    target_code: str
    rationale: str


class SourceChunkSchema(CamelModel):
    """Extracted passage with exact document citation locators."""

    id: int
    chunk_index: int
    page_number: int | None = None
    pdf_page: int | None = None
    verbatim: bool = False
    chapter_section: str | None = None
    heading: str | None = None
    content: str


class SourceSchema(CamelModel):
    """Ingested organizational source document summary."""

    id: str
    code: str
    filename: str
    title: str
    file_type: str
    file_size_kb: int
    department: str
    uploaded_by: str
    uploaded_at: str
    status: Literal["pending", "processing", "completed", "failed"]
    extraction_summary: str
    source_url: str | None = None
    publisher: str | None = None
    publication_date: str | None = None
    citation_text: str | None = None
    checksum_sha256: str | None = None
    retrieved_at: str | None = None
    page_count: int | None = None
    error_message: str | None = None
    archived_at: str | None = None
    has_original: bool = False
    extracted_entities: list[ExtractedEntityPreviewSchema] = Field(default_factory=list)
    proposed_relationships: list[ProposedRelationshipPreviewSchema] = Field(
        default_factory=list
    )
    chunks: list[SourceChunkSchema] = Field(default_factory=list)
    raw_excerpt: str = ""


class AssumptionShiftSchema(CamelModel):
    """Previous vs. observed assumption shift on a timeline event."""

    previous: str
    observed: str


class EventSchema(CamelModel):
    """Chronological organizational event."""

    id: str
    timestamp: str
    display_date: str
    display_time: str
    title: str
    summary: str
    category: str
    department: str
    primary_entity_id: str
    related_entity_ids: list[str] = Field(default_factory=list)
    actor_name: str | None = None
    evidence_code: str | None = None
    assumption_shift: AssumptionShiftSchema | None = None


class InsightAssumptionSideSchema(CamelModel):
    """Assumption or observed-evidence comparison block inside an insight."""

    label: str
    value: str
    source_code: str
    source_title: str
    date: str
    page_ref: str | None = None


class InsightEvidenceItemSchema(CamelModel):
    """Provenance record linking a MemoryInsight to a Source / SourceChunk."""

    source_id: str
    source_chunk_id: int | None = None
    evidence_role: Literal["supports", "challenges", "contextual"]
    evidence_classification: EvidenceClassificationLiteral = "unknown"
    page_number: int | None = None
    pdf_page: int | None = None
    verbatim: bool = False
    chapter_section: str | None = None
    heading: str | None = None
    excerpt: str | None = None


class InsightSchema(CamelModel):
    """Memory insight / assumption drift record."""

    id: str
    code: str
    title: str
    category: str
    evidence_classification: EvidenceClassificationLiteral = "analyst_synthesis"
    severity: Literal["high", "medium", "low"]
    archived_at: str | None = None
    status: Literal["open", "monitoring", "reviewed"]
    detected_at: str
    department: str
    summary: str
    reasoning: str
    original_assumption: InsightAssumptionSideSchema
    new_evidence: InsightAssumptionSideSchema
    related_decision_id: str
    affected_entity_ids: list[str] = Field(default_factory=list)
    supporting_source_ids: list[str] = Field(default_factory=list)
    confidence: float | None = None
    reviewed_by: str | None = None
    reviewed_at: str | None = None
    evidence: list[InsightEvidenceItemSchema] = Field(default_factory=list)


class InsightStatusUpdateRequest(CamelModel):
    """Validated PATCH payload for updating a memory insight review status."""

    status: Literal["open", "monitoring", "reviewed"]
    reviewed_by: str | None = None


Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
DepartmentName = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]


class SourceUpdateRequest(CamelModel):
    title: Title | None = None
    department: DepartmentName | None = None
    archived: bool | None = None


class FindingWriteRequest(CamelModel):
    title: Title
    summary: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=8000)]
    chunk_ids: list[Annotated[int, Field(gt=0)]] | None = Field(default=None, max_length=24)


class OverviewStatsSchema(CamelModel):
    """Database-computed workspace overview metrics."""

    total_entities: int
    total_relationships: int
    evidence_supported_relationships: int
    total_sources: int
    total_events: int
    open_insights: int


class WorkspaceResponse(CamelModel):
    """Findings and document summaries needed to open a case."""
    organization: OrganizationSchema
    organizations: list[OrganizationSchema]
    sources: list[SourceSchema]
    insights: list[InsightSchema]


class OverviewResponse(WorkspaceResponse):
    """Full workspace overview for existing API clients."""

    entities: list[EntitySchema]
    relationships: list[RelationshipSchema]
    events: list[EventSchema]
    conversations: list[Any] = Field(default_factory=list)
    notifications: list[Any] = Field(default_factory=list)
    stats: OverviewStatsSchema
    recent_decisions: list[EntitySchema] = Field(default_factory=list)
    recent_events: list[EventSchema] = Field(default_factory=list)
