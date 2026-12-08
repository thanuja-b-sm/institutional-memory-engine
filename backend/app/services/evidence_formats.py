"""Format policy and versioned, deterministic passage extraction."""

import csv
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from app.core.config import Settings

PDF_PAGES = 1_000
PDF_CHARACTERS = 5_000_000
NOTE_BYTES = 256_000
QUEUE_FILES = 5
FORMAT_BYTES = {".pdf": 50_000_000, ".txt": 10_000_000, ".csv": 20_000_000, ".tsv": 20_000_000}
MEDIA_TYPES = {".pdf": "application/pdf", ".txt": "text/plain", ".csv": "text/csv", ".tsv": "text/tab-separated-values"}
CHUNK_CHARACTERS = 2_000
Locator = Literal["page", "line", "record"]


class IntakeError(ValueError):
    def __init__(self, code: str, message: str, status: int = 422) -> None:
        super().__init__(message)
        self.code = code
        self.status = status


@dataclass(frozen=True)
class Passage:
    content: str
    kind: Locator
    start: int
    end: int


@dataclass
class Extraction:
    passages: list[Passage]
    pages: int | None = None
    pages_without_text: int | None = None


def intake_limits(settings: Settings) -> dict:
    return {
        "fileBytes": {
            ext[1:]: min(limit, settings.max_upload_size_mb * 1_000_000)
            for ext, limit in FORMAT_BYTES.items()
        },
        "pdfPages": PDF_PAGES,
        "noteBytes": NOTE_BYTES,
        "queueFiles": QUEUE_FILES,
    }


def fragments(text: str) -> Iterator[str]:
    start = 0
    while start < len(text):
        end = min(len(text), start + CHUNK_CHARACTERS)
        if end < len(text):
            earliest = start + 2 * CHUNK_CHARACTERS // 3
            boundary = max(text.rfind(separator, earliest, end) for separator in (" ", "\n", "\t"))
            if boundary >= earliest:
                end = boundary + 1
        yield text[start:end]
        start = end


def pack_units(kind: Locator, units: Iterator[tuple[int, str]]) -> list[Passage]:
    passages: list[Passage] = []
    block: list[str] = []
    length = start = end = 0
    for position, text in units:
        if not text.strip():
            continue
        if block and (length + len(text) + 1 > CHUNK_CHARACTERS or position != end + 1 or kind == "page"):
            passages.append(Passage("\n".join(block), kind, start, end))
            block, length = [], 0
        if len(text) > CHUNK_CHARACTERS:
            passages.extend(Passage(part, kind, position, position) for part in fragments(text))
            continue
        if not block:
            start = position
        block.append(text)
        length += len(text) + 1
        end = position
    if block:
        passages.append(Passage("\n".join(block), kind, start, end))
    return passages


def _validate_text(text: str) -> str:
    if any(ord(char) < 32 and char not in "\t\n\r" or 127 <= ord(char) <= 159 for char in text):
        raise IntakeError("invalid_text", "Remove unsupported control characters and try again.")
    return text


def _records(path: Path, delimiter: str) -> Iterator[tuple[int, str]]:
    with path.open(encoding="utf-8-sig", newline="") as input_file, path.open(encoding="utf-8-sig", newline="") as raw:
        # A second sequential reader preserves the original records and quoting in searchable text.
        reader = csv.reader(input_file, delimiter=delimiter, strict=True)
        consumed = record = 0
        try:
            for cells in reader:
                pieces = [raw.readline() for _ in range(reader.line_num - consumed)]
                consumed = reader.line_num
                if cells:
                    record += 1
                    yield record, _validate_text("".join(pieces).rstrip("\r\n"))
        except csv.Error as exc:
            raise IntakeError(
                "invalid_record", f"Check quoting or shorten the field in record {record + 1}, then try again.",
            ) from exc


def extract_text(path: Path, delimiter: str | None) -> Extraction:
    with path.open("rb") as raw:
        if raw.read(5) == b"%PDF-":
            raise IntakeError("file_format", "This file is a PDF. Upload it with a .pdf extension.", 415)
    try:
        if delimiter:
            passages = pack_units("record", _records(path, delimiter))
        else:
            with path.open(encoding="utf-8-sig", newline=None) as stream:
                passages = pack_units("line", (
                    (index, _validate_text(line.rstrip("\n")))
                    for index, line in enumerate(stream, 1)
                ))
    except UnicodeError as exc:
        raise IntakeError("invalid_encoding", "Save the file as UTF-8 and try again.") from exc
    if not passages:
        raise IntakeError("empty_text", "Add some text or choose a file with content.")
    return Extraction(passages)
