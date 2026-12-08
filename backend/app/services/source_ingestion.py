"""Stage, validate, deduplicate and publish workspace evidence."""

from collections.abc import Iterator
from contextlib import contextmanager
from hashlib import sha256
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory
from typing import BinaryIO
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.base import utc_now
from app.models.source import EvidenceArtifact, ExtractionRevision, Source, SourceChunk, SourceOriginal, SourceStatus
from app.services.evidence_formats import IntakeError, MEDIA_TYPES, intake_limits, extract_text
from app.services.evidence_storage import BLOCK_BYTES, EvidenceStorage, evidence_key
from app.services.pdf_extraction import extract_pdf

PIPELINE_VERSION = "ev01-v1"


def source_filename(value: str) -> str:
    filename = PurePosixPath(value.replace("\\", "/")).name
    if not filename.strip() or len(filename) > 255 or not filename.isprintable():
        raise IntakeError("invalid_filename", "Choose a file with a valid name of up to 255 characters.")
    return filename


def note_filename(title: str) -> str:
    cleaned = "".join(char if char not in '/\\:*?"<>|' else "_" for char in title)
    return f"{cleaned[:251].strip(' .') or 'Note'}.txt"


@contextmanager
def staged_original(stream: BinaryIO, limit: int) -> Iterator[tuple[Path, str, int]]:
    with TemporaryDirectory(prefix="ime-evidence-") as directory:
        path = Path(directory) / "original"
        digest = sha256()
        size = 0
        with path.open("wb") as output:
            while block := stream.read(BLOCK_BYTES):
                size += len(block)
                if size > limit:
                    raise IntakeError("file_size", f"Choose a smaller file. The limit is {limit / 1_000_000:g} MB.", 413)
                digest.update(block)
                output.write(block)
        if not size:
            raise IntakeError("empty_file", "Choose a file that contains text.")
        yield path, digest.hexdigest(), size


def lock_original(db: Session, key: str) -> None:
    lock_id = int.from_bytes(sha256(key.encode()).digest()[:8], "big", signed=True)
    db.execute(select(func.pg_advisory_xact_lock(lock_id)))


def duplicate_source_id(db: Session, organization_id: str, digest: str) -> str | None:
    source_id = db.scalar(select(EvidenceArtifact.source_id).where(
        EvidenceArtifact.organization_id == organization_id, EvidenceArtifact.sha256 == digest,
    ))
    if source_id is not None:
        return source_id
    # Resolve duplicates while older originals are waiting for migration.
    return db.scalar(select(Source.id).join(SourceOriginal).where(
        Source.organization_id == organization_id, Source.checksum_sha256 == digest,
    ))


def save_evidence(
    db: Session, *, storage: EvidenceStorage, settings: Settings, organization_id: str,
    uploaded_by: str, filename: str, stream: BinaryIO, department: str | None = None,
    delimiter: str | None = None, note_title: str | None = None,
) -> tuple[str, bool]:
    filename = source_filename(filename)
    suffix = PurePosixPath(filename).suffix.lower()
    if suffix not in MEDIA_TYPES:
        raise IntakeError("file_format", "Choose a text-based PDF, UTF-8 TXT, CSV, or TSV file.", 415)
    if delimiter is not None and (suffix != ".csv" or delimiter not in {",", ";"}):
        raise IntakeError("delimiter", "Choose comma or semicolon for a CSV file.")
    if suffix == ".csv":
        delimiter = delimiter or ","
    elif suffix == ".tsv":
        delimiter = "\t"
    department = (department or "").strip() or None
    if department and (len(department) > 100 or not department.isprintable()):
        raise IntakeError("department", "Enter a department of up to 100 characters.")
    limits = intake_limits(settings)
    limit = limits["noteBytes"] if note_title is not None else limits["fileBytes"][suffix[1:]]
    with staged_original(stream, limit) as (path, digest, size):
        existing = duplicate_source_id(db, organization_id, digest)
        # No open SQL transaction during document parsing.
        db.rollback()
        if existing:
            return existing, False
        extraction = extract_pdf(path) if suffix == ".pdf" else extract_text(path, delimiter)
        key = evidence_key(organization_id, digest)
        lock_original(db, key)
        existing = duplicate_source_id(db, organization_id, digest)
        if existing:
            db.rollback()
            return existing, False
        storage.publish(key, path, digest, size)
        source_id = str(uuid4())
        now = utc_now()
        db.add(Source(
            id=source_id, organization_id=organization_id, name=note_title or filename,
            original_filename=filename, file_type=suffix[1:].upper(), mime_type=MEDIA_TYPES[suffix],
            department=department, file_size_bytes=size, checksum_sha256=digest,
            status=SourceStatus.COMPLETED.value, uploaded_at=now, processed_at=now,
            metadata_={
                "code": f"UPLOAD-{source_id[:8].upper()}",
                "uploadedBy": uploaded_by, "pageCount": extraction.pages,
                "pagesWithoutText": extraction.pages_without_text, "hasOriginal": True,
            },
        ))
        db.flush()
        revision = ExtractionRevision(
            source_id=source_id, pipeline_version=PIPELINE_VERSION, delimiter=delimiter,
        )
        db.add(revision)
        db.add(EvidenceArtifact(
            source_id=source_id, organization_id=organization_id, sha256=digest,
            storage_key=key, byte_count=size, filename=filename, media_type=MEDIA_TYPES[suffix],
        ))
        db.flush()
        db.add_all(SourceChunk(
            source_id=source_id, revision_id=revision.id, chunk_index=index, content=passage.content,
            page_number=passage.start if passage.kind == "page" else None,
            locator_kind=passage.kind, locator_start=passage.start, locator_end=passage.end,
        ) for index, passage in enumerate(extraction.passages))
        db.commit()
        return source_id, True
