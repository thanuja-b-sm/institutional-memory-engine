"""Canonical camelCase Pydantic schemas aligned with frontend TypeScript contracts."""

from typing import Annotated, Literal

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


EvidenceClassificationLiteral = Literal[
    "documented_fact",
    "investigation_finding",
    "formal_recommendation",
    "documented_implementation",
    "analyst_synthesis",
    "unknown",
]

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]


class PassageLocator(CamelModel):
    kind: Literal["page", "line", "record"]
    start: int
    end: int


class EvidenceReferenceSchema(CamelModel):
    """Stored passage and its source locator."""

    id: str
    source_id: str
    source_chunk_id: int
    organization_id: str
    revision_id: int
    document_code: str
    document_title: str
    locator: PassageLocator | None = None
    page_number: int | None = None
    pdf_page: int | None = None
    verbatim: bool = False
    section: str | None = None
    heading: str | None = None
    excerpt: str
    evidence_classification: EvidenceClassificationLiteral = "unknown"
    publication_date: str | None = None
    captured_at: str


class SourceChunkSchema(CamelModel):
    """Extracted passage with exact document citation locators."""

    id: int
    chunk_index: int
    locator: PassageLocator | None = None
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
    pages_without_text: int | None = None
    error_message: str | None = None
    archived_at: str | None = None
    has_original: bool = False
    chunks: list[SourceChunkSchema] = Field(default_factory=list)
    raw_excerpt: str = ""


class IntakeSourceSchema(SourceSchema):
    intake_outcome: Literal["created", "duplicate"]


class PassageDetailSchema(CamelModel):
    source: SourceSchema
    passage: EvidenceReferenceSchema
    previous: EvidenceReferenceSchema | None
    following: EvidenceReferenceSchema | None
    superseded: bool


class DocumentFindingCitationSchema(CamelModel):
    source_chunk_id: int
    quote: str
    locator: PassageLocator | None = None
    page_number: int | None = None


class DocumentFindingDraftSchema(CamelModel):
    id: str
    title: str
    statement: str
    evidence_classification: EvidenceClassificationLiteral
    citations: list[DocumentFindingCitationSchema]
    status: Literal["pending", "approved", "rejected"]
    insight_id: str | None = None
    reviewed_by: str | None = None
    reviewed_at: str | None = None


class DocumentAnalysisSchema(CamelModel):
    id: str
    source_id: str
    status: Literal["running", "completed", "partial", "failed"]
    provider: str
    model: str
    prompt_version: str
    summary: str | None = None
    findings: list[DocumentFindingDraftSchema] = Field(default_factory=list)
    error_message: str | None = None
    started_at: str
    completed_at: str | None = None


class DocumentFindingDraftUpdate(CamelModel):
    title: Title | None = None
    statement: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1800)] | None = None
    rejected: bool = False


class DocumentFindingApprove(CamelModel):
    title: Title | None = None
    statement: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1800)] | None = None


class IntakePolicySchema(CamelModel):
    file_bytes: dict[str, int]
    pdf_pages: int
    note_bytes: int
    queue_files: int


class SourceLibrarySchema(CamelModel):
    sources: list[SourceSchema]
    next_cursor: str | None
    policy: IntakePolicySchema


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

    id: int
    source_id: str
    source_chunk_id: int | None = None
    locator: PassageLocator | None = None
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


DepartmentName = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]


class SourceUpdateRequest(CamelModel):
    title: Title | None = None
    department: DepartmentName | None = None
    archived: bool | None = None


class FindingWriteRequest(CamelModel):
    title: Title
    summary: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=8000)]
    chunk_ids: list[Annotated[int, Field(gt=0)]] | None = Field(default=None, max_length=24)


class WorkspaceResponse(CamelModel):
    """Findings and document summaries for a workspace."""
    organization: OrganizationSchema
    organizations: list[OrganizationSchema]
    sources: list[SourceSchema]
    insights: list[InsightSchema]
