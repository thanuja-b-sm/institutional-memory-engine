"""Replace all app records in a disposable, migrated local *_demo database."""

import argparse
from io import BytesIO
import sys
from uuid import uuid4

from sqlalchemy import select, text
from sqlalchemy.engine import Connection, make_url
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app import demo_data as data
from app.core.config import Settings, get_settings
from app.core.database import get_engine_for_url
from app.create_user import provision_user
from app.models import Base, InsightEvidence, MemoryInsight, OrganizationMembership, SourceChunk, User
from app.schemas.decision import DecisionFields, IncidentWrite, ReviewSubmit
from app.services.decision_workflow import (
    create_decision, create_incident, get_decision, start_review, write_review,
)
from app.services.evidence_formats import IntakeError
from app.services.evidence_storage import StorageError, evidence_storage
from app.services.source_ingestion import save_evidence
from app.services.workspaces import create_workspace


def require_demo_target(settings: Settings, expected_db: str) -> str:
    if settings.app_env != "development" or settings.evidence_storage != "local":
        raise ValueError("The exercise requires APP_ENV=development and EVIDENCE_STORAGE=local.")
    if settings.database_url is None:
        raise ValueError("Set DATABASE_URL to the disposable demo database.")
    url = settings.database_url.get_secret_value()
    target = make_url(url)
    if (
        target.host not in {"localhost", "127.0.0.1", "::1"}
        or target.query
        or not expected_db.endswith("_demo")
        or target.database != expected_db
    ):
        raise ValueError("--reset must name the configured loopback PostgreSQL database ending in _demo.")
    return url


def approve(db: Session, fields: DecisionFields, passage_ids: list[int], actor: User, reason: str) -> str:
    decision = create_decision(db, data.MAIN, fields.title, None)
    draft = decision.open_review
    assert draft is not None
    write_review(db, get_decision(db, data.MAIN, decision.id), draft.id, ReviewSubmit(
        revision=draft.revision, fields=fields, passage_ids=passage_ids, outcome="approve", reason=reason,
    ), actor)
    return decision.id


def seed(db: Session, settings: Settings) -> None:
    for workspace_id, (name, slug) in data.WORKSPACES.items():
        if create_workspace(db, name=name, slug=slug) != workspace_id:
            raise ValueError(f"Demo workspace ID does not match its slug: {workspace_id}.")

    users: dict[str, User] = {}
    for handle, (name, workspaces) in data.PEOPLE.items():
        memberships = iter(workspaces.items())
        workspace_id, role = next(memberships)
        account = provision_user(
            db, email=f"{handle}@ime-demo.example", full_name=name,
            organization_id=workspace_id, role=role,
            password=data.PASSWORD, confirm_password=data.PASSWORD,
        )
        user = db.get(User, account.user_id)
        assert user is not None
        for workspace_id, role in memberships:
            db.add(OrganizationMembership(
                id=f"mem_{uuid4().hex}", user_id=user.id, organization_id=workspace_id, role=role,
            ))
        db.commit()
        users[handle] = user

    storage = evidence_storage(settings)
    passages: dict[str, list[int]] = {}
    sources: dict[str, str] = {}
    for key, (workspace, uploader, department, filename, title, content) in data.EVIDENCE.items():
        source_id, _ = save_evidence(
            db, storage=storage, settings=settings, organization_id=workspace,
            uploaded_by=users[uploader].full_name, filename=filename, department=department,
            note_title=title, stream=BytesIO(data.source_text(content)),
        )
        sources[key] = source_id
        passages[key] = list(db.scalars(
            select(SourceChunk.id).where(SourceChunk.source_id == source_id).order_by(SourceChunk.chunk_index),
        ))

    approve(db, data.HALL_PLAN, passages["minutes"], users["anushka"],
            "Committee approved the relocation plan with a review after first use.")
    create_incident(db, data.MAIN, IncidentWrite(
        title=data.MISSED_CLASS,
        description="Four households reached the original gate after the WLG-HALL-01 venue moved. "
                    "Two more households were absent for unknown reasons.",
        occurred_at=data.INCIDENT_TIME, identifiers=[data.HALL],
        passage_ids=passages["attendance"] + passages["feedback"],
    ))
    signs = approve(db, data.SIGN_PLAN, passages["minutes"], users["fazna"],
                    "Approved a temporary sign at the usual entrance while materials were trialled.")
    decision = get_decision(db, data.MAIN, signs)
    review = start_review(db, decision, None)
    write_review(db, decision, review.id, ReviewSubmit(
        revision=review.revision, passage_ids=passages["signs"], outcome="revise",
        reason="The paper signs curled in rain, and readers checked the reusable replacement.",
        fields=data.SIGN_PLAN.model_copy(update={
            "effective_date": data.SIGN_TRIAL_DATE,
            "assumptions": "A volunteer posts the weather-resistant board with arrows and Sinhala and Tamil text.",
            "observed_outcome": "Trial readers could read the sign in daylight. Attendance impact is unmeasured.",
        }),
    ), users["fazna"])

    finding = MemoryInsight(
        id=f"finding-{uuid4().hex}", organization_id=data.MAIN, type="Finding",
        title="Sending the SMS did not confirm receipt",
        description="The message was sent at 7:18 a.m., but four households reported reaching the original gate. "
                    "Shared phones were reported. The reason for two absences is still unknown.",
    )
    db.add(finding)
    db.flush()
    db.add_all(
        InsightEvidence(organization_id=data.MAIN, insight_id=finding.id, source_id=sources[key],
                        source_chunk_id=passage_id, evidence_role="contextual")
        for key in ("feedback", "attendance") for passage_id in passages[key]
    )
    db.commit()


def reset(connection: Connection, settings: Settings, expected_db: str) -> None:
    with connection.begin():
        actual_db, loopback = connection.execute(text(
            "SELECT current_database(), inet_server_addr() <<= inet '127.0.0.0/8' "
            "OR inet_server_addr() = inet '::1'",
        )).one()
        if actual_db != expected_db or not loopback:
            raise ValueError("Connected server did not resolve to the named local demo database.")
        connection.execute(text("SET LOCAL search_path TO public"))
        connection.execute(text("SET LOCAL lock_timeout TO '5s'"))
        tables = ", ".join(
            f"public.{connection.dialect.identifier_preparer.quote(name)}" for name in sorted(Base.metadata.tables)
        )
        # Deliberately avoid CASCADE and keep sequences advancing so stale passage IDs stay stale.
        connection.execute(text(f"TRUNCATE TABLE {tables}"))
        # Normal services commit and roll back their units of work. Savepoints keep
        # the complete reset atomic, including those service calls.
        with Session(bind=connection, join_transaction_mode="create_savepoint",
                     autoflush=False, expire_on_commit=False) as db:
            seed(db, settings)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reset", required=True, metavar="DATABASE",
                        help="Confirm that every app account and record in this database may be replaced.")
    args = parser.parse_args(argv)
    try:
        settings = get_settings()
        url = require_demo_target(settings, args.reset)
        with get_engine_for_url(url).connect() as connection:
            reset(connection, settings, args.reset)
    except SQLAlchemyError as exc:
        print(f"Demo reset failed ({type(exc).__name__}). Check migrations and stop local app writers.",
              file=sys.stderr)
        return 1
    except (ValueError, IntakeError, StorageError) as exc:
        print(f"Demo reset failed: {exc}", file=sys.stderr)
        return 1
    print(f"Loaded the Weligama exercise into {args.reset}.")
    for handle, (name, workspaces) in data.PEOPLE.items():
        print(f"  {handle}@ime-demo.example  {name} ({workspaces[data.MAIN]})")
    print(f"Local exercise password: {data.PASSWORD}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
