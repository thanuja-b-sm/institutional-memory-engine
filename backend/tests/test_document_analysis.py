"""Document finding citation verification checks without a database or provider key."""

from types import SimpleNamespace

from app.services.document_analysis import ModelDocumentAnalysis, _verified_findings, verified_source_quote


def test_quote_matching_normalizes_unicode_and_whitespace_but_returns_source_text():
    excerpt = "The café\u00a0reported “pressure—loss” after 12 days."
    model_quote = "The cafe\u0301 reported \"pressure-loss\" after 12 days."

    assert verified_source_quote(excerpt, model_quote) == "The café\u00a0reported “pressure—loss” after 12 days."


def test_quote_matching_rejects_text_that_is_not_in_the_passage():
    assert verified_source_quote("The valve failed after 12 days.", "The valve failed after 13 days.") is None


def test_unverified_finding_is_omitted_while_verified_finding_is_retained():
    source_quote = "The seal failed after 18 days."
    answer = ModelDocumentAnalysis.model_validate({
        "summary": "A seal failed.",
        "findings": [
            {
                "title": "Verified finding", "statement": "The seal failed.",
                "classification": "documented_fact",
                "citations": [{"label": "P1", "quote": "The seal failed after 18 days."}],
            },
            {
                "title": "Unverified finding", "statement": "The seal failed sooner.",
                "classification": "analyst_synthesis",
                "citations": [{"label": "P2", "quote": "The seal failed after 18 days."}],
            },
        ],
    })
    chunk = SimpleNamespace(id=17, locator_kind=None, locator_start=None, locator_end=None, page_number=3, pdf_page=3)

    findings, invalid_count = _verified_findings(
        answer, [chunk], [{"label": "P1", "excerpt": source_quote}],
    )

    assert invalid_count == 1
    assert len(findings) == 1
    assert findings[0]["title"] == "Verified finding"
    assert findings[0]["citations"][0]["quote"] == source_quote
    assert findings[0]["citations"][0]["locator"] == {"kind": "page", "start": 3, "end": 3}


def test_quotes_match_within_punctuation_and_preserve_decomposed_source():
    assert verified_source_quote("The cafe\u0301 reported a 12 bar peak.", "café reported a 12 bar peak") == "cafe\u0301 reported a 12 bar peak"
    assert verified_source_quote("Pressure reached 112 bar.", "12 bar") is None
    assert verified_source_quote("First line. Other text. Second line.", "First line. Second line.") is None
