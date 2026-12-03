"""Extract and save source uploads without making a model call."""

from collections.abc import Iterable
from hashlib import sha256
from io import BytesIO
from pathlib import PurePosixPath

from pypdf import PdfReader
from pypdf.errors import PdfReadError
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models.base import utc_now
from app.models.source import Source, SourceChunk, SourceOriginal, SourceStatus

UPLOAD_TYPES = {
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".csv": "text/csv",
}
MAX_PDF_PAGES = 200
MAX_EXTRACTED_CHARACTERS = 500_000
CHUNK_CHARACTERS = 2_000


class UnsupportedSourceError(ValueError):
    """The requested file format is not supported."""


def source_filename(value: str) -> str:
    filename = PurePosixPath(value.replace("\\", "/")).name.strip()
    if not filename or len(filename) > 255 or not filename.isprintable():
        raise ValueError("Choose a file with a valid name of up to 255 characters.")
    return filename


def extract_source(
    filename: str, content: bytes
) -> tuple[str, str, int | None, list[tuple[int | None, str]]]:
    extension = PurePosixPath(filename).suffix.lower()
    if extension not in UPLOAD_TYPES:
        raise UnsupportedSourceError("Upload a text-based PDF, UTF-8 TXT, or UTF-8 CSV file.")
    if not content:
        raise ValueError("The file is empty.")

    page_count = None
    if extension == ".pdf":
        try:
            reader = PdfReader(BytesIO(content))
            if reader.is_encrypted:
                raise ValueError("Remove the PDF password before uploading.")
            page_count = len(reader.pages)
            if page_count > MAX_PDF_PAGES:
                raise ValueError(f"PDFs must contain at most {MAX_PDF_PAGES} pages.")
            pages = ((number, page.extract_text() or "") for number, page in enumerate(reader.pages, 1))
            chunks = split_source_text(pages)
        except (PdfReadError, RecursionError, NotImplementedError, OverflowError) as exc:
            raise ValueError("The PDF could not be read.") from exc
    else:
        try:
            decoded = content.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise ValueError("Save the text file using UTF-8 and try again.") from exc
        if any(not (character.isprintable() or character in "\n\r\t") for character in decoded):
            raise ValueError("The file contains unsupported control characters.")
        chunks = split_source_text([(None, decoded)])

    if not chunks:
        raise ValueError("No extractable text was found. Use a PDF with selectable text or a text file.")
    return extension[1:].upper(), UPLOAD_TYPES[extension], page_count, chunks


def split_source_text(
    pages: Iterable[tuple[int | None, str]],
) -> list[tuple[int | None, str]]:
    chunks: list[tuple[int | None, str]] = []
    characters = 0
    for page_number, content in pages:
        text = content.replace("\x00", "").strip()
        characters += len(text)
        if characters > MAX_EXTRACTED_CHARACTERS:
            raise ValueError("The document has too much text. Split it into smaller files.")
        while text:
            end = min(len(text), CHUNK_CHARACTERS)
            if end < len(text):
                space = max(text.rfind(" ", 0, end), text.rfind("\n", 0, end))
                if space > end // 2:
                    end = space
            chunks.append((page_number, text[:end].rstrip()))
            text = text[end:].lstrip()
    return chunks


def save_source_upload(
    db: Session,
    *,
    organization_id: str,
    uploaded_by: str,
    filename: str,
    department: str | None,
    content: bytes,
) -> str:
    """Save the file and its passages in one transaction, including concurrent retries."""
    filename = source_filename(filename)
    department = (department or "").strip() or None
    if department and (len(department) > 100 or not department.isprintable()):
        raise ValueError("Enter a department of up to 100 characters.")
    file_type, mime_type, page_count, chunks = extract_source(filename, content)

    checksum = sha256(content).hexdigest()
    namespace = f"{organization_id}:{checksum}".encode()
    source_id = f"upload-{sha256(namespace).hexdigest()[:56]}"
    now = utc_now()
    source = Source.__table__
    saved_id = db.scalar(
        insert(source)
        .values(
            id=source_id,
            organization_id=organization_id,
            name=filename,
            original_filename=filename,
            file_type=file_type,
            mime_type=mime_type,
            department=department,
            file_size_bytes=len(content),
            checksum_sha256=checksum,
            status=SourceStatus.COMPLETED.value,
            uploaded_at=now,
            processed_at=now,
            metadata={
                "code": f"UPLOAD-{checksum[:8].upper()}",
                "uploadedBy": uploaded_by,
                "pageCount": page_count,
                "hasOriginal": True,
            },
        )
        .on_conflict_do_nothing(index_elements=[source.c.id])
        .returning(source.c.id)
    )
    if saved_id is not None:
        db.add(SourceOriginal(source_id=source_id, content=content))
        db.add_all(
            SourceChunk(source_id=source_id, chunk_index=index, page_number=page, content=text)
            for index, (page, text) in enumerate(chunks)
        )
    db.commit()
    return source_id
