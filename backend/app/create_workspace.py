"""Create a workspace from the server console without loading sample data."""

import argparse
import re
import secrets
import sys

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import get_session_factory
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
        with db.begin():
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
    except IntegrityError as exc:
        raise ValueError("Couldn’t create the workspace. Check that the ID is unused and the owner account exists.") from exc

    return workspace_id


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Create an empty workspace.")
    parser.add_argument("--name", required=True)
    parser.add_argument("--slug", required=True, help="Short workspace ID, such as operations.")
    parser.add_argument("--owner-email", help="Give an existing active app account owner access.")
    args = parser.parse_args(argv)

    with get_session_factory()() as db:
        try:
            workspace_id = create_workspace(db, name=args.name, slug=args.slug, owner_email=args.owner_email)
        except ValueError as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 1
    print(f"Workspace created: {workspace_id}")
    if args.owner_email is None:
        print(f"Provision an owner with python -m app.create_user --org {workspace_id} "
              "--role owner --email OWNER_EMAIL --name OWNER_NAME.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
