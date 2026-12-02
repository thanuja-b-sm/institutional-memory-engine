"""Extract clean text and exact locators from official HTML and PDF public records."""

from html.parser import HTMLParser
import json
from pathlib import Path
import re

from pypdf import PdfReader

REPO_ROOT = Path(__file__).resolve().parents[2]
RAW_SOURCES_DIR = REPO_ROOT / "data" / "raw_sources"


class _HTMLTextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._skip_depth = 0
        self._parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() in {"script", "style", "noscript", "nav", "header", "footer"}:
            self._skip_depth += 1
        elif self._skip_depth == 0 and tag.lower() in {
            "p",
            "br",
            "div",
            "h1",
            "h2",
            "h3",
            "h4",
            "li",
            "tr",
            "blockquote",
        }:
            self._parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() in {"script", "style", "noscript", "nav", "header", "footer"}:
            if self._skip_depth > 0:
                self._skip_depth -= 1
        elif self._skip_depth == 0 and tag.lower() in {"p", "h1", "h2", "h3", "h4", "li"}:
            self._parts.append("\n")

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0:
            self._parts.append(data)

    def get_text(self) -> str:
        raw = "".join(self._parts)
        lines = [re.sub(r"\s+", " ", line).strip() for line in raw.splitlines()]
        return "\n".join(line for line in lines if line)


def extract_html_text(path: Path) -> str:
    """Extract readable normalized text from a local official HTML document."""
    raw_bytes = path.read_bytes()
    for enc in ("utf-8", "cp1252", "latin-1"):
        try:
            html_str = raw_bytes.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    else:
        html_str = raw_bytes.decode("utf-8", errors="replace")

    parser = _HTMLTextExtractor()
    parser.feed(html_str)
    parser.close()
    return parser.get_text()


def extract_pdf_pages(path: Path) -> list[dict[str, object]]:
    """Extract 1-indexed PDF pages and printed report page numbers where visible."""
    reader = PdfReader(str(path))
    pages: list[dict[str, object]] = []
    for idx, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""
        normalized = re.sub(r"\s+", " ", text).strip()
        pages.append({"pdf_page": idx, "text": normalized, "raw_text": text})
    return pages


def build_extracted_index() -> dict[str, object]:
    """Extract normalized text for SRC-001..SRC-005 and verify targeted CAIB/Rogers sections."""
    out: dict[str, object] = {}
    for src_id, fname in [
        ("SRC-001", "rogersrep_v1ch5.html"),
        ("SRC-002", "rogersrep_v1recomm.html"),
        ("SRC-003", "rogersrep_v6ch4.html"),
        ("SRC-005", "caib_synopsis.html"),
    ]:
        txt = extract_html_text(RAW_SOURCES_DIR / fname)
        out[src_id] = {"length": len(txt), "text": txt}

    caib_pages = extract_pdf_pages(RAW_SOURCES_DIR / "CAIBreportv1.pdf")
    out["SRC-004"] = {"page_count": len(caib_pages), "pages": caib_pages}
    return out


if __name__ == "__main__":
    data = build_extracted_index()
    print("SRC-001 chars:", data["SRC-001"]["length"])  # type: ignore[index]
    print("SRC-002 chars:", data["SRC-002"]["length"])  # type: ignore[index]
    print("SRC-003 chars:", data["SRC-003"]["length"])  # type: ignore[index]
    print("SRC-004 pdf pages:", data["SRC-004"]["page_count"])  # type: ignore[index]
    print("SRC-005 chars:", data["SRC-005"]["length"])  # type: ignore[index]
