"""Verify model quotes inside the exact excerpt sent to the provider."""

from bisect import bisect_right
import re
import unicodedata

_QUOTE_EQUIVALENTS = str.maketrans({
    "‘": "'", "’": "'", "‛": "'", "“": '"', "”": '"', "‟": '"',
    "‐": "-", "‑": "-", "‒": "-", "–": "-", "—": "-", "−": "-",
})


def _normalize(text: str) -> str:
    return unicodedata.normalize("NFC", text).translate(_QUOTE_EQUIVALENTS)


def verified_source_quote(excerpt: str, quote: str) -> str | None:
    """Allow formatting differences and return the original contiguous source slice."""
    words = _normalize(quote).split()
    if not words:
        return None
    pattern = r"\s+".join(map(re.escape, words))
    if re.match(r"\w", words[0][0]):
        pattern = r"(?<!\w)" + pattern
    if re.match(r"\w", words[-1][-1]):
        pattern += r"(?!\w)"

    normalized = _normalize(excerpt)
    match = re.search(pattern, normalized)
    if match is None:
        return None
    start, end = match.span()
    if not unicodedata.is_normalized("NFC", excerpt):
        # NFC can compose multiple source code points. Translate normalized boundaries
        # back to the source before slicing, including any combining marks.
        offsets = range(len(excerpt) + 1)

        def normalized_length(offset: int) -> int:
            return len(_normalize(excerpt[:offset]))

        start = bisect_right(offsets, start, key=normalized_length) - 1
        end = bisect_right(offsets, end, key=normalized_length) - 1
    actual = excerpt[start:end]
    return actual if _normalize(actual).split() == words else None
