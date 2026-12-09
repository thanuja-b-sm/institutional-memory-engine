"""Workspace provisioning shared by the browser and operator CLI."""

import re
import secrets

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import normalize_email
from app.models.auth import OrganizationMembership, User
from app.models.organization import Organization
from app.schemas.memory import OrganizationSchema
from app.schemas.workspace import ManagedRole, WorkspaceMember
from app.services.auth_service import AuthContext, AuthorizationError
from app.services.memory_repository import get_organization, require_organization

ADMIN_ROLES = frozenset({"owner", "admin"})


class MembershipConflictError(ValueError):
    """The account already has a different workspace role."""


def create_workspace(
    db: Session, *, name: str, slug: str, owner_email: str | None = None
) -> str:
    name = name.strip()
    slug = slug.strip().lower()
    if not name or len(name) > 255:
        raise ValueError("Enter a workspace name of up to 255 characters.")
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug) or len(slug) > 60:
        raise ValueError("Use up to 60 letters, digits, and hyphens for the workspace ID.")

    workspace_id = f"org-{slug}"
    try:
        owner = None
        if owner_email is not None:
            owner = db.scalar(select(User).where(User.email == normalize_email(owner_email), User.is_active.is_(True)))
            if owner is None:
                raise ValueError("No active account matches the owner email.")
        if db.get(Organization, workspace_id) is not None:
            raise ValueError("That workspace ID is already in use.")
        db.add(Organization(id=workspace_id, name=name, slug=slug))
        if owner is not None:
            db.flush()
            db.add(OrganizationMembership(
                id=f"mem_{secrets.token_urlsafe(9)}",
                user_id=owner.id,
                organization_id=workspace_id,
                role="owner",
            ))
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ValueError("Couldn’t create the workspace. Check that the ID is unused and the owner account exists.") from exc

    return workspace_id


def rename_workspace(db: Session, auth: AuthContext, workspace_id: str, name: str) -> OrganizationSchema:
    workspace = require_organization(db, auth=auth, organization_id=workspace_id, allowed_roles=ADMIN_ROLES)
    workspace.name = name
    db.commit()
    return get_organization(db, auth=auth, organization_id=workspace_id)


def _member_view(membership: OrganizationMembership, user: User) -> WorkspaceMember:
    return WorkspaceMember(id=membership.id, name=user.full_name, email=user.email, role=membership.role)


def list_members(db: Session, auth: AuthContext, workspace_id: str) -> list[WorkspaceMember]:
    workspace = require_organization(db, auth=auth, organization_id=workspace_id, allowed_roles=ADMIN_ROLES)
    rows = db.execute(
        select(OrganizationMembership, User).join(User)
        .where(OrganizationMembership.organization_id == workspace.id)
        .order_by(User.full_name, User.email)
    )
    return [_member_view(membership, user) for membership, user in rows]


def _lock_workspace(db: Session, auth: AuthContext, workspace_id: str) -> str:
    workspace = require_organization(db, auth=auth, organization_id=workspace_id, allowed_roles=ADMIN_ROLES)
    return db.execute(
        select(Organization.id).where(Organization.id == workspace.id).with_for_update(key_share=True)
    ).scalar_one()


def assign_member(
    db: Session, auth: AuthContext, workspace_id: str, email: str, role: ManagedRole,
) -> tuple[WorkspaceMember, bool]:
    workspace_id = _lock_workspace(db, auth, workspace_id)
    user = db.scalar(select(User).where(User.email == normalize_email(email), User.is_active.is_(True)))
    if user is None:
        raise LookupError("No active account matches that email.")

    statement = (
        insert(OrganizationMembership)
        .values(id=f"mem_{secrets.token_urlsafe(18)}", user_id=user.id, organization_id=workspace_id, role=role)
        .on_conflict_do_nothing(index_elements=["user_id", "organization_id"])
        .returning(OrganizationMembership)
    )
    membership = db.scalar(statement)
    created = membership is not None
    if membership is None:
        membership = db.scalars(select(OrganizationMembership).where(
            OrganizationMembership.organization_id == workspace_id,
            OrganizationMembership.user_id == user.id,
        )).one()
        if membership.role != role:
            raise MembershipConflictError("This account already has a workspace role. Use the role control to change it.")
    result = _member_view(membership, user)
    db.commit()
    return result, created


def update_member(
    db: Session, auth: AuthContext, workspace_id: str, membership_id: str, role: ManagedRole | None,
) -> WorkspaceMember | None:
    workspace_id = _lock_workspace(db, auth, workspace_id)
    row = db.execute(
        select(OrganizationMembership, User).join(User).where(
            OrganizationMembership.organization_id == workspace_id,
            OrganizationMembership.id == membership_id,
        )
    ).one_or_none()
    if row is None:
        raise LookupError("Membership not found in this workspace.")
    membership, user = row
    if membership.role in ADMIN_ROLES:
        raise AuthorizationError("Owner and admin roles are managed through account provisioning.")
    if role is None:
        db.delete(membership)
        result = None
    else:
        membership.role = role
        result = _member_view(membership, user)
    db.commit()
    return result
