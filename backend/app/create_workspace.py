"""Create a workspace from the server console without loading sample data."""

import argparse
import sys

from app.core.database import get_session_factory
from app.services.workspaces import create_workspace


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
