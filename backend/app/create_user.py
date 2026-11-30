"""Secure administrative CLI for provisioning user accounts and organization memberships."""

import argparse
from collections.abc import Callable
from dataclasses import dataclass
import getpass
import secrets
import sys

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_session_factory
from app.core.security import hash_password, normalize_email
from app.models.auth import VALID_MEMBERSHIP_ROLES, OrganizationMembership, User
from app.models.organization import Organization

MIN_PASSWORD_LENGTH = 12


class ProvisioningError(ValueError):
    """Raised when CLI user provisioning validation fails."""


@dataclass(frozen=True)
class ProvisionedAccount:
    """Safe summary returned after creating a user account (never includes password)."""

    user_id: str
    email: str
    full_name: str
    organization_id: str
    role: str


def provision_user(
    db: Session,
    *,
    email: str,
    full_name: str,
    organization_id: str,
    role: str,
    password: str,
    confirm_password: str,
) -> ProvisionedAccount:
    """Validate inputs, hash password with Argon2id, and persist User + OrganizationMembership."""
    normalized_email = normalize_email(email)
    if not normalized_email or "@" not in normalized_email:
        raise ProvisioningError("A valid email address is required.")

    cleaned_name = full_name.strip()
    if not cleaned_name:
        raise ProvisioningError("Full name must not be empty.")

    cleaned_org_id = organization_id.strip()
    if not cleaned_org_id:
        raise ProvisioningError("Organization ID is required.")

    cleaned_role = role.strip().lower()
    if cleaned_role not in VALID_MEMBERSHIP_ROLES:
        allowed = ", ".join(VALID_MEMBERSHIP_ROLES)
        raise ProvisioningError(f"Unsupported role '{role}'. Expected one of: {allowed}.")

    if password != confirm_password:
        raise ProvisioningError("Passwords do not match.")

    if len(password) < MIN_PASSWORD_LENGTH:
        raise ProvisioningError(
            f"Password must be at least {MIN_PASSWORD_LENGTH} characters long."
        )

    org = db.get(Organization, cleaned_org_id)
    if org is None:
        raise ProvisioningError(
            f"Organization '{cleaned_org_id}' does not exist in PostgreSQL."
        )

    existing_user = db.scalar(select(User).where(User.email == normalized_email))
    if existing_user is not None:
        raise ProvisioningError(
            f"An account with email '{normalized_email}' already exists."
        )

    user_id = f"usr_{secrets.token_urlsafe(9)}"
    membership_id = f"mem_{secrets.token_urlsafe(9)}"

    user = User(
        id=user_id,
        email=normalized_email,
        full_name=cleaned_name,
        password_hash=hash_password(password),
        is_active=True,
    )
    membership = OrganizationMembership(
        id=membership_id,
        user_id=user_id,
        organization_id=org.id,
        role=cleaned_role,
    )
    db.add(user)
    db.add(membership)
    db.commit()

    return ProvisionedAccount(
        user_id=user_id,
        email=normalized_email,
        full_name=cleaned_name,
        organization_id=org.id,
        role=cleaned_role,
    )


def build_parser() -> argparse.ArgumentParser:
    """Create argument parser (never accepts password on command line)."""
    parser = argparse.ArgumentParser(
        prog="python -m app.create_user",
        description="Provision an authenticated user and organization membership.",
    )
    parser.add_argument("--email", required=True, help="User email address")
    parser.add_argument("--name", required=True, help="User display full name")
    parser.add_argument(
        "--org",
        required=True,
        help="Target organization ID (e.g. org-space-shuttle-case-study)",
    )
    parser.add_argument(
        "--role",
        required=True,
        choices=VALID_MEMBERSHIP_ROLES,
        help="Organization role",
    )
    return parser


def main(
    argv: list[str] | None = None,
    *,
    prompt_fn: Callable[[str], str] = getpass.getpass,
    session_factory: Callable[[], Session] | None = None,
) -> int:
    """CLI entrypoint prompting safely for password and confirmation."""
    parser = build_parser()
    args = parser.parse_args(argv)

    password = prompt_fn("Password (min 12 chars): ")
    confirm = prompt_fn("Confirm password: ")

    factory = session_factory or get_session_factory()
    with factory() as db:
        try:
            created = provision_user(
                db,
                email=args.email,
                full_name=args.name,
                organization_id=args.org,
                role=args.role,
                password=password,
                confirm_password=confirm,
            )
        except ProvisioningError as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 1

    print(
        f"Provisioned user {created.email} ({created.full_name}) "
        f"in {created.organization_id} with role '{created.role}'."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
