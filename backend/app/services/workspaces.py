"""Workspace provisioning shared by the browser and operator CLI."""

import re
import secrets

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import normalize_email
from app.models.auth import OrganizationMembership, User
from app.models.organization import Organization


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
