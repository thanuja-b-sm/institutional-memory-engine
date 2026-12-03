"""Organization-scoped source records and document uploads."""

from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.api.deps import (
    get_current_auth,
    raise_http_for_service_error,
    require_csrf,
)
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.models.source import SourceOriginal
from app.schemas.memory import SourceSchema, SourceUpdateRequest
from app.services.auth_service import (
    WRITE_ROLES,
    AuthContext,
    authorize_organization_access,
)
from app.services.memory_repository import get_source, get_source_record, list_sources, update_source
from app.services.source_ingestion import UnsupportedSourceError, save_source_upload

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
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> list[SourceSchema]:
    """Return source document records scoped to an authorized organization."""
    try:
        return list_sources(
            db,
            auth=auth,
            organization_id=organization_id or organization_id_snake,
            status=status_filter,
            department=department,
            file_type=file_type or file_type_snake,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.post(
    "/sources/upload",
    status_code=status.HTTP_201_CREATED,
    response_model=SourceSchema,
    summary="Upload and extract a source document",
)
def upload_source(
    organization_id: str | None = Query(default=None, alias="organizationId"),
    organization_id_form: str | None = Form(default=None, alias="organizationId"),
    department: str | None = Form(default=None),
    file: UploadFile | None = File(default=None),
    auth: AuthContext = Depends(require_csrf),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> SourceSchema:
    """Save an original upload and its extracted text before returning."""
    try:
        membership = authorize_organization_access(
            auth,
            requested_org_id=organization_id or organization_id_form,
            allowed_roles=WRITE_ROLES,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)

    if file is None:
        raise HTTPException(status_code=422, detail="Choose a document to upload.")
    size_limit = settings.max_upload_size_mb * 1024 * 1024
    content = file.file.read(size_limit + 1)
    if len(content) > size_limit:
        raise HTTPException(
            status_code=413,
            detail=f"The file exceeds the {settings.max_upload_size_mb} MB upload limit.",
        )

    try:
        source_id = save_source_upload(
            db,
            organization_id=membership.organization_id,
            uploaded_by=auth.user.full_name,
            filename=file.filename or "",
            department=department,
            content=content,
        )
    except UnsupportedSourceError as exc:
        raise HTTPException(status_code=415, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return get_source(
        db, auth=auth, source_id=source_id, organization_id=membership.organization_id,
        include_chunks=False,
    )


@router.get("/sources/{source_id}", response_model=SourceSchema)
def read_source(
    source_id: str,
    organization_id: str | None = Query(default=None, alias="organizationId"),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> SourceSchema:
    try:
        return get_source(db, auth=auth, source_id=source_id, organization_id=organization_id)
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.get("/sources/{source_id}/original", response_class=Response)
def download_source(
    source_id: str,
    organization_id: str | None = Query(default=None, alias="organizationId"),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> Response:
    try:
        source = get_source_record(db, auth=auth, source_id=source_id, organization_id=organization_id)
    except Exception as exc:
        raise_http_for_service_error(exc)
    original = db.get(SourceOriginal, source.id)
    if original is None:
        raise HTTPException(status_code=404, detail="No uploaded original is stored for this source.")
    filename = quote(source.original_filename or source.name, safe="")
    return Response(
        content=original.content,
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{filename}",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.patch("/sources/{source_id}", response_model=SourceSchema)
def patch_source(
    source_id: str,
    payload: SourceUpdateRequest,
    organization_id: str | None = Query(default=None, alias="organizationId"),
    auth: AuthContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> SourceSchema:
    try:
        return update_source(db, auth=auth, source_id=source_id, organization_id=organization_id, payload=payload)
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.delete("/sources/{source_id}", response_model=SourceSchema)
def delete_source(
    source_id: str,
    organization_id: str | None = Query(default=None, alias="organizationId"),
    auth: AuthContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> SourceSchema:
    return patch_source(source_id, SourceUpdateRequest(archived=True), organization_id, auth, db)
