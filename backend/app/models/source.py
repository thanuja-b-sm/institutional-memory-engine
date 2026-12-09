"""Source document and SourceChunk ORM models."""

from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    Computed,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    select,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR
from sqlalchemy.orm import Mapped, column_property, mapped_column

from app.models.base import Base, TimestampMixin, utc_now


class SourceStatus(StrEnum):
    """Processing lifecycle status of an ingested source document."""

    PENDING = "pending"
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"


class Source(TimestampMixin, Base):
    """Ingested organizational source document metadata."""

    __tablename__ = "sources"
    __table_args__ = (
        UniqueConstraint("organization_id", "id"),
        Index("ix_sources_library", "organization_id", "uploaded_at", "id"),
        CheckConstraint(
            "status IN ('pending', 'processing', 'completed', 'failed')",
            name="status_valid",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    original_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    file_type: Mapped[str] = mapped_column(String(32), nullable=False)
    mime_type: Mapped[str | None] = mapped_column(String(128), nullable=True)
    department: Mapped[str | None] = mapped_column(String(100), nullable=True, index=True)
    file_size_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    checksum_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    storage_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    source_url: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    publisher: Mapped[str | None] = mapped_column(String(255), nullable=True)
    publication_date: Mapped[str | None] = mapped_column(String(64), nullable=True)
    citation_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    retrieved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    status: Mapped[str] = mapped_column(
        String(32),
        default=SourceStatus.PENDING.value,
        nullable=False,
        index=True,
    )
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    metadata_: Mapped[dict[str, Any]] = mapped_column(
        "metadata",
        JSONB,
        default=dict,
        nullable=False,
    )
    uploaded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    processed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )


class EvidenceArtifact(Base):
    """Reference to the immutable original in private object storage."""

    __tablename__ = "evidence_artifacts"
    __table_args__ = (
        ForeignKeyConstraint(
            ["organization_id", "source_id"],
            ["sources.organization_id", "sources.id"],
            ondelete="CASCADE",
        ),
        UniqueConstraint("organization_id", "sha256"),
        CheckConstraint("byte_count > 0", name="positive_bytes"),
    )

    source_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[str] = mapped_column(String(64), nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    storage_key: Mapped[str] = mapped_column(String(160), unique=True, nullable=False)
    byte_count: Mapped[int] = mapped_column(Integer, nullable=False)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    media_type: Mapped[str] = mapped_column(String(128), nullable=False)


class ExtractionRevision(Base):
    """Versioned provenance for searchable passages."""

    __tablename__ = "extraction_revisions"
    __table_args__ = (
        UniqueConstraint("source_id", "id"),
        Index(
            "ix_extraction_revisions_active", "source_id", unique=True,
            postgresql_where=text("superseded_at IS NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    source_id: Mapped[str] = mapped_column(ForeignKey("sources.id", ondelete="CASCADE"), nullable=False)
    pipeline_version: Mapped[str] = mapped_column(String(40), nullable=False)
    delimiter: Mapped[str | None] = mapped_column(String(1))
    superseded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class SourceChunk(Base):
    """Extracted text passage chunk belonging to a Source."""

    __tablename__ = "source_chunks"
    __table_args__ = (
        UniqueConstraint("source_id", "id"),
        UniqueConstraint("revision_id", "chunk_index"),
        ForeignKeyConstraint(
            ["source_id", "revision_id"],
            ["extraction_revisions.source_id", "extraction_revisions.id"],
            ondelete="CASCADE",
        ),
        Index("ix_source_chunks_search", "search_vector", postgresql_using="gin"),
        CheckConstraint(
            "(locator_kind IS NULL AND locator_start IS NULL AND locator_end IS NULL) OR "
            "(locator_kind IS NOT NULL AND locator_kind IN ('page', 'line', 'record') AND "
            "locator_start IS NOT NULL AND locator_end IS NOT NULL AND "
            "locator_start > 0 AND locator_end >= locator_start AND "
            "(locator_kind <> 'page' OR locator_start = locator_end))",
            name="valid_locator",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    source_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("sources.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    revision_id: Mapped[int] = mapped_column(Integer, nullable=False)
    locator_kind: Mapped[str | None] = mapped_column(String(10))
    locator_start: Mapped[int | None] = mapped_column(Integer)
    locator_end: Mapped[int | None] = mapped_column(Integer)
    search_vector: Mapped[str] = mapped_column(
        TSVECTOR, Computed("to_tsvector('simple'::regconfig, content)", persisted=True),
        nullable=False,
    )
    chunk_index: Mapped[int] = mapped_column(Integer, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    page_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    chapter_section: Mapped[str | None] = mapped_column(String(255), nullable=True)
    heading: Mapped[str | None] = mapped_column(String(255), nullable=True)
    metadata_: Mapped[dict[str, Any]] = mapped_column(
        "metadata",
        JSONB,
        default=dict,
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )

    @property
    def pdf_page(self) -> int | None:
        return self.metadata_.get("pdfPage")

    @property
    def verbatim(self) -> bool:
        return self.metadata_.get("verbatim") is True


class SourceOriginal(Base):
    """Original bytes of a user upload, loaded only for explicit downloads."""

    __tablename__ = "source_originals"

    source_id: Mapped[str] = mapped_column(
        ForeignKey("sources.id", ondelete="CASCADE"), primary_key=True
    )
    content: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)


Source.has_original = column_property(
    select(EvidenceArtifact.source_id)
    .where(EvidenceArtifact.source_id == Source.id)
    .correlate_except(EvidenceArtifact)
    .exists()
    | select(SourceOriginal.source_id)
    .where(SourceOriginal.source_id == Source.id)
    .correlate_except(SourceOriginal)
    .exists()
)
