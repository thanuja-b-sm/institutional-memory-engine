"""Source document listing and deferred upload routes."""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.memory import SourceSchema
from app.services.memory_repository import NotFoundError, list_sources

router = APIRouter()


@router.get(
    "/sources",
    response_model=list[SourceSchema],
    summary="List organizational source records",
)
def read_sources(
    status_filter: str | None = Query(default=None, alias="status"),
    department: str | None = Query(default=None),
    file_type: str | None = Query(default=None, alias="fileType"),
    file_type_snake: str | None = Query(default=None, alias="file_type"),
    organization_id: str | None = Query(default=None, alias="organizationId"),
    organization_id_snake: str | None = Query(default=None, alias="organization_id"),
    db: Session = Depends(get_db),
) -> list[SourceSchema]:
    """Return source document records stored in PostgreSQL."""
    try:
        return list_sources(
            db,
            organization_id=organization_id or organization_id_snake,
            status=status_filter,
            department=department,
            file_type=file_type or file_type_snake,
        )
    except NotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(exc),
        ) from exc


@router.post(
    "/sources/upload",
    status_code=status.HTTP_501_NOT_IMPLEMENTED,
    summary="Upload source document (deferred to Phase 5)",
)
def upload_source_deferred() -> None:
    """Explicit 501 stub until real file ingestion and Gemini extraction in Phase 5."""
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Document upload and Gemini extraction are deferred to Phase 5.",
    )
