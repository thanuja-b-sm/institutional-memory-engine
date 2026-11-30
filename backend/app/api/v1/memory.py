"""Deferred Ask Memory AI reasoning route."""

from fastapi import APIRouter, HTTPException, status

router = APIRouter()


@router.post(
    "/memory/ask",
    status_code=status.HTTP_501_NOT_IMPLEMENTED,
    summary="Ask organizational memory (deferred to Phase 5)",
)
def ask_memory_deferred() -> None:
    """Explicit 501 stub until Gemini organizational reasoning is added in Phase 5."""
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Ask Memory AI reasoning is deferred to Phase 5 (Gemini integration).",
    )
