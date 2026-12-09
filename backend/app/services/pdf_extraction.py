"""Run untrusted PDF extraction in a bounded child process without app credentials."""

import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import monotonic

import psutil
from pypdf import PdfReader, apply_configuration
from pypdf.errors import PyPdfError

from app.services.evidence_formats import Extraction, IntakeError, Passage, PDF_CHARACTERS, PDF_PAGES, pack_units

PDF_TIMEOUT = 90
PDF_MEMORY = 768 * 1024 * 1024


def extract_pdf(path: Path) -> Extraction:
    with TemporaryDirectory(prefix="ime-pdf-") as directory:
        result = Path(directory) / "passages.json"
        environment = {key: os.environ[key] for key in ("SYSTEMROOT", "WINDIR", "LANG") if key in os.environ}
        with subprocess.Popen(
            [sys.executable, "-I", "-m", "app.services.pdf_extraction", str(path.resolve()), str(result)],
            cwd=directory, env=environment, stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        ) as child:
            deadline = monotonic() + PDF_TIMEOUT
            try:
                process = psutil.Process(child.pid)
                while child.poll() is None:
                    memory = process.memory_info().rss
                    if monotonic() >= deadline or memory > PDF_MEMORY:
                        raise IntakeError("pdf_resources", "This PDF took too many resources to read. Split it into smaller PDFs and try again.")
                    try:
                        child.wait(timeout=0.1)
                    except subprocess.TimeoutExpired:
                        continue
            except psutil.NoSuchProcess:
                pass
            finally:
                if child.poll() is None:
                    child.kill()
                    child.wait()
        if not result.exists() or child.returncode:
            raise IntakeError("invalid_pdf", "Export a fresh copy of the PDF and try again.")
        payload = json.loads(result.read_text(encoding="utf-8"))
        if "error" in payload:
            raise IntakeError(*payload["error"])
        payload["passages"] = [Passage(**item) for item in payload["passages"]]
        return Extraction(**payload)


def _extract(path: Path) -> Extraction:
    with path.open("rb") as stream:
        if not stream.read(8).startswith(b"%PDF-"):
            raise IntakeError("invalid_pdf", "Choose a valid PDF file.")
        stream.seek(0)
        reader = PdfReader(stream)
        if reader.is_encrypted:
            raise IntakeError("locked_pdf", "Remove PDF password protection and upload a new copy.")
        count = len(reader.pages)
        if count > PDF_PAGES:
            raise IntakeError("pdf_pages", f"Split the PDF into files of {PDF_PAGES:,} pages or fewer.")
        characters = skipped = 0

        def pages():
            nonlocal characters, skipped
            for number, page in enumerate(reader.pages, 1):
                text = (page.extract_text() or "").replace("\x00", "").strip()
                characters += len(text)
                if characters > PDF_CHARACTERS:
                    raise IntakeError("pdf_text_limit", "This PDF contains too much text. Split it into smaller PDFs.")
                if not text:
                    skipped += 1
                yield number, text

        passages = pack_units("page", pages())
    if not passages:
        raise IntakeError("ocr_required", "Run OCR, then upload the searchable PDF.")
    return Extraction(passages, count, skipped)


if __name__ == "__main__":
    from dataclasses import asdict

    try:
        with apply_configuration(jbig2dec_binary=None, page_tree_maximum_entries=4_000):
            payload = asdict(_extract(Path(sys.argv[1])))
    except IntakeError as exc:
        payload = {"error": [exc.code, str(exc), exc.status]}
    except (PyPdfError, RecursionError, OverflowError, ValueError, NotImplementedError, KeyError, TypeError):
        payload = {"error": ["invalid_pdf", "Export a fresh copy of the PDF and try again."]}
    Path(sys.argv[2]).write_text(json.dumps(payload, ensure_ascii=True), encoding="utf-8")
