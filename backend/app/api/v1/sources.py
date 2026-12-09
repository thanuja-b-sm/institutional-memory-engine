"""Organization-scoped source records and document uploads."""

from contextlib import contextmanager
from io import BytesIO
import json
import logging
from urllib.parse import quote

from anyio import Semaphore, WouldBlock
from pydantic import Field
from sqlalchemy.exc import SQLAlchemyError
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.formparsers import MultiPartException

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.evidence_body import BodyTooLarge, LIMIT_DETAIL, TRANSFER_DETAIL, body_size_error, bounded_request
from app.api.deps import (
    get_current_auth,
    raise_http_for_service_error,
    require_csrf,
)
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.models.source import EvidenceArtifact, SourceOriginal
from app.schemas.base import CamelModel
from app.schemas.memory import IntakeSourceSchema, PassageDetailSchema, SourceLibrarySchema, SourceSchema, SourceUpdateRequest
from app.services.auth_service import (
    WRITE_ROLES,
    AuthContext,
    AuthorizationError,
    authorize_organization_access,
)
from app.services.memory_repository import get_passage_detail, get_source, get_source_record, list_sources, source_library, update_source
from app.services.evidence_formats import IntakeError, intake_limits
from app.services.evidence_storage import BLOCK_BYTES, StorageError, evidence_storage
from app.services.source_ingestion import note_filename, save_evidence
from app.services.document_analysis import generate_analysis
from app.core.request_trace import trace

router = APIRouter()
logger = logging.getLogger(__name__)
PRIVATE_HEADERS = {"Cache-Control": "private, no-store"}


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


_intake_slots = Semaphore(2)


@contextmanager
def intake_slot():
    try:
        _intake_slots.acquire_nowait()
    except WouldBlock as exc:
        raise IntakeError("intake_busy", "Uploads are busy. Try this item again in a moment.", 503) from exc
    try:
        yield
    finally:
        _intake_slots.release()


class NoteRequest(CamelModel):
    organization_id: str | None = Field(None, max_length=64)
    title: str = Field(max_length=255)
    text: str


@router.get("/sources/library", response_model=SourceLibrarySchema)
def read_source_library(
    organization_id: str | None = Query(None, alias="organizationId"),
    q: str = Query("", max_length=255),
    archived: bool = False,
    cursor: str | None = Query(None, max_length=256),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> SourceLibrarySchema:
    try:
        sources, next_cursor = source_library(
            db, auth=auth, organization_id=organization_id, query=q, archived=archived, cursor=cursor,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)
    return SourceLibrarySchema.model_validate({
        "sources": sources, "nextCursor": next_cursor, "policy": intake_limits(settings),
    })


def check_intake_scope(auth: AuthContext, organization_id: str | None) -> None:
    if organization_id or len(auth.memberships) == 1:
        write_scope(auth, organization_id)
    elif not any(membership.role in WRITE_ROLES for membership in auth.memberships):
        raise_http_for_service_error(AuthorizationError("You do not have permission to add evidence."))


def write_scope(auth: AuthContext, organization_id: str | None) -> str:
    try:
        return authorize_organization_access(auth, organization_id, allowed_roles=WRITE_ROLES).organization_id
    except Exception as exc:
        raise_http_for_service_error(exc)


def publish_response(
    db: Session, auth: AuthContext, organization_id: str, settings: Settings, response: Response,
    uploader: str, **input_fields,
) -> IntakeSourceSchema:
    try:
        source_id, created = save_evidence(
            db, storage=evidence_storage(settings), settings=settings, organization_id=organization_id,
            uploaded_by=uploader, **input_fields,
        )
    except (StorageError, SQLAlchemyError, OSError) as exc:
        db.rollback()
        logger.warning("Evidence intake failed (%s).", type(exc).__name__)
        raise IntakeError("intake_unavailable", "Evidence storage is temporarily unavailable. Try this item again.", 503) from exc
    source = get_source(db, auth=auth, source_id=source_id, organization_id=organization_id, include_chunks=False)
    if created:
        source_record = get_source_record(db, auth=auth, source_id=source_id, organization_id=organization_id)
        try:
            generate_analysis(db, source=source_record, settings=settings)
        except Exception as exc:
            db.rollback()
            trace("upload_analysis_error", warning=True, source_id=source_id, error_type=type(exc).__name__)
    response.status_code = 201 if created else 200
    return IntakeSourceSchema(**source.model_dump(), intake_outcome="created" if created else "duplicate")


@router.post("/sources/upload", status_code=201, response_model=IntakeSourceSchema)
async def upload_source(
    request: Request,
    response: Response,
    organization_id: str | None = Query(None, alias="organizationId"),
    auth: AuthContext = Depends(require_csrf),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> IntakeSourceSchema:
    check_intake_scope(auth, organization_id)
    if not request.headers.get("content-type", "").lower().startswith("multipart/form-data"):
        raise IntakeError("missing_file", "Choose one file to upload.")
    uploader = auth.user.full_name
    await run_in_threadpool(db.rollback)
    body_limit = max(intake_limits(settings)["fileBytes"].values()) + 64_000
    with intake_slot():
        try:
            async with bounded_request(request, body_limit).form(max_files=1, max_fields=3, max_part_size=4096) as form:
                names = [name for name, _ in form.multi_items()]
                if len(set(names)) != len(names) or set(names) - {"file", "organizationId", "department", "delimiter"}:
                    raise IntakeError("invalid_form", "Check the upload fields and try again.")
                upload = form.get("file")
                if not isinstance(upload, UploadFile):
                    raise IntakeError("missing_file", "Choose one file to upload.")
                fields = {name: form.get(name) for name in ("organizationId", "department", "delimiter")}
                if any(value is not None and not isinstance(value, str) for value in fields.values()):
                    raise IntakeError("invalid_form", "Check the upload fields and try again.")
                workspace = write_scope(auth, organization_id or fields["organizationId"])
                return await run_in_threadpool(
                    publish_response, db, auth, workspace, settings, response, uploader,
                    filename=upload.filename or "", stream=upload.file, department=fields["department"],
                    delimiter=fields["delimiter"],
                )
        except StarletteHTTPException as exc:
            if exc.detail == LIMIT_DETAIL:
                raise body_size_error() from exc
            if exc.detail == TRANSFER_DETAIL:
                raise IntakeError("transfer_interrupted", TRANSFER_DETAIL, 408) from exc
            if exc.status_code == 400:
                raise IntakeError("invalid_form", "Choose one document and check the upload fields.") from exc
            raise


@router.post("/sources/note", status_code=201, response_model=IntakeSourceSchema)
async def create_note(
    request: Request,
    response: Response,
    organization_id: str | None = Query(None, alias="organizationId"),
    auth: AuthContext = Depends(require_csrf),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> IntakeSourceSchema:
    check_intake_scope(auth, organization_id)
    uploader = auth.user.full_name
    await run_in_threadpool(db.rollback)
    with intake_slot():
        try:
            raw = await bounded_request(request, intake_limits(settings)["noteBytes"] * 6 + 4096).body()
            note = NoteRequest.model_validate(json.loads(raw))
            title = note.title.strip()
            text = note.text.encode("utf-8")
        except BodyTooLarge as exc:
            raise body_size_error() from exc
        except MultiPartException as exc:
            raise IntakeError("transfer_interrupted", TRANSFER_DETAIL, 408) from exc
        except IntakeError:
            raise
        except ValueError as exc:
            raise IntakeError("invalid_note", "Enter a title and plain text, then try again.") from exc
        if not title or not title.isprintable():
            raise IntakeError("note_title", "Enter a title of up to 255 characters for this note.")
        workspace = write_scope(auth, organization_id or note.organization_id)
        return await run_in_threadpool(
            publish_response, db, auth, workspace, settings, response, uploader,
            filename=note_filename(title), stream=BytesIO(text), note_title=title,
        )


@router.get("/sources/{source_id}", response_model=SourceSchema)
def read_source(
    source_id: str,
    organization_id: str | None = Query(default=None, alias="organizationId"),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
    include_passages: bool = Query(True, alias="includePassages"),
) -> SourceSchema:
    try:
        return get_source(db, auth=auth, source_id=source_id, organization_id=organization_id, include_chunks=include_passages)
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.get("/sources/{source_id}/passages/{chunk_id}", response_model=PassageDetailSchema)
def read_passage(
    source_id: str,
    response: Response,
    chunk_id: int = Path(gt=0, le=2_147_483_647),
    organization_id: str = Query(alias="organizationId", min_length=1, max_length=64),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> PassageDetailSchema:
    response.headers.update(PRIVATE_HEADERS)
    try:
        return get_passage_detail(db, auth=auth, organization_id=organization_id, source_id=source_id, chunk_id=chunk_id)
    except Exception as exc:
        raise_http_for_service_error(exc, headers=PRIVATE_HEADERS)


@router.get("/sources/{source_id}/original", response_class=Response)
def download_source(
    source_id: str,
    organization_id: str | None = Query(default=None, alias="organizationId"),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    try:
        source = get_source_record(db, auth=auth, source_id=source_id, organization_id=organization_id)
    except Exception as exc:
        raise_http_for_service_error(exc, headers=PRIVATE_HEADERS)
    artifact = db.get(EvidenceArtifact, source.id)
    filename = quote((artifact.filename if artifact else source.original_filename) or source.name, safe="")
    headers = {
        "Content-Disposition": f"attachment; filename*=UTF-8''{filename}",
        **PRIVATE_HEADERS,
        "X-Content-Type-Options": "nosniff",
    }
    if artifact:
        try:
            data = evidence_storage(settings).open(artifact.storage_key)
        except StorageError as exc:
            raise HTTPException(503, "The original is temporarily unavailable. Try again later.", headers=PRIVATE_HEADERS) from exc
        headers["Content-Length"] = str(artifact.byte_count)

        def read_blocks():
            try:
                while block := data.read(BLOCK_BYTES):
                    yield block
            finally:
                data.close()

        return StreamingResponse(
            read_blocks(), media_type="application/octet-stream", headers=headers, background=BackgroundTask(data.close),
        )
    original = db.get(SourceOriginal, source.id)
    if original is None:
        raise HTTPException(status_code=404, detail="No original is stored for this source.", headers=PRIVATE_HEADERS)
    return Response(content=original.content, media_type="application/octet-stream", headers=headers)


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
