"""Organization workspace API routes."""

from secrets import token_hex

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, raise_http_for_service_error, require_csrf
from app.core.database import get_db
from app.schemas.memory import OrganizationSchema
from app.services.auth_service import AuthContext
from app.services.memory_repository import get_organization
from app.schemas.workspace import MemberAssignment, MemberRole, WorkspaceMember, WorkspaceMembers, WorkspaceName
from app.services.workspaces import (
    ADMIN_ROLES, MembershipConflictError, assign_member, create_workspace, list_members, rename_workspace, update_member,
)

router = APIRouter()


@router.get(
    "/organization",
    response_model=OrganizationSchema,
    summary="Get active organization workspace",
)
def read_organization(
    organization_id: str | None = Query(default=None, alias="organizationId"),
    organization_id_snake: str | None = Query(default=None, alias="organization_id"),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> OrganizationSchema:
    """Return an authorized organization workspace."""
    try:
        return get_organization(
            db,
            auth=auth,
            organization_id=organization_id or organization_id_snake,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.post("/organization", response_model=OrganizationSchema, status_code=201)
def add_workspace(
    payload: WorkspaceName,
    auth: AuthContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> OrganizationSchema:
    if not any(membership.role in ADMIN_ROLES for membership in auth.memberships):
        raise HTTPException(status_code=403, detail="Only workspace owners and admins can create a workspace.")
    try:
        workspace_id = create_workspace(
            db, name=payload.name, slug=f"workspace-{token_hex(6)}", owner_email=auth.user.email
        )
    except ValueError as exc:
        raise_http_for_service_error(exc)
    return OrganizationSchema(id=workspace_id, name=payload.name.strip(), subtitle="")


@router.patch("/organization/{workspace_id}", response_model=OrganizationSchema)
def rename(workspace_id: str, payload: WorkspaceName, auth: AuthContext = Depends(require_csrf), db: Session = Depends(get_db)):
    try:
        return rename_workspace(db, auth, workspace_id, payload.name)
    except (PermissionError, LookupError, ValueError) as exc:
        raise_http_for_service_error(exc)


@router.get("/organization/{workspace_id}/members", response_model=WorkspaceMembers)
def members(workspace_id: str, auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    try:
        return WorkspaceMembers(members=list_members(db, auth, workspace_id))
    except (PermissionError, LookupError, ValueError) as exc:
        raise_http_for_service_error(exc)


@router.post("/organization/{workspace_id}/members", status_code=201, response_model=WorkspaceMember,
             responses={200: {"model": WorkspaceMember}})
def assign(workspace_id: str, payload: MemberAssignment, response: Response,
           auth: AuthContext = Depends(require_csrf), db: Session = Depends(get_db)):
    try:
        member, created = assign_member(db, auth, workspace_id, payload.email, payload.role)
    except MembershipConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except (PermissionError, LookupError, ValueError) as exc:
        raise_http_for_service_error(exc)
    response.status_code = 201 if created else 200
    return member


@router.patch("/organization/{workspace_id}/members/{membership_id}", response_model=WorkspaceMember)
def change_role(workspace_id: str, membership_id: str, payload: MemberRole,
                auth: AuthContext = Depends(require_csrf), db: Session = Depends(get_db)):
    try:
        return update_member(db, auth, workspace_id, membership_id, payload.role)
    except (PermissionError, LookupError, ValueError) as exc:
        raise_http_for_service_error(exc)


@router.delete("/organization/{workspace_id}/members/{membership_id}", status_code=204)
def remove(workspace_id: str, membership_id: str, auth: AuthContext = Depends(require_csrf), db: Session = Depends(get_db)):
    try:
        update_member(db, auth, workspace_id, membership_id, None)
    except (PermissionError, LookupError, ValueError) as exc:
        raise_http_for_service_error(exc)
    return Response(status_code=204)
