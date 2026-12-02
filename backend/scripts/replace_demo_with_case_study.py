"""Safe development-database transition from Nexora demo data to Space Shuttle Safety Case Study."""

import json
import secrets
import sys
from pathlib import Path
from urllib.parse import urlparse

from sqlalchemy import create_engine, delete, select, text
from sqlalchemy.orm import sessionmaker

SCRIPTS_DIR = Path(__file__).resolve().parent
BACKEND_DIR = SCRIPTS_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from app.core.config import get_settings  # noqa: E402
from app.models import (  # noqa: E402
    LoginRateLimit,
    Organization,
    OrganizationMembership,
    User,
    UserSession,
)
from app.models.base import utc_now  # noqa: E402
from import_case_study import SOURCES_REGISTRY_PATH, import_case_study  # noqa: E402


def main() -> None:
    """Migrate owner membership, remove org-nexora records, and import real case study."""
    settings = get_settings()
    if settings.database_url is None:
        raise RuntimeError("DATABASE_URL is not configured.")
    url = settings.database_url.get_secret_value()
    db_name = urlparse(url).path.lstrip("/")
    if db_name != "institutional_memory":
        raise RuntimeError(
            f"Refusing to run dev migration against '{db_name}' (expected 'institutional_memory')."
        )

    engine = create_engine(url, pool_pre_ping=True, future=True)
    factory = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )

    registry = json.loads(SOURCES_REGISTRY_PATH.read_text(encoding="utf-8"))
    ws = registry["workspace"]
    target_org_id = str(ws["id"])

    with factory() as db:
        users = list(db.scalars(select(User).order_by(User.created_at.asc())).all())
        if len(users) != 1:
            raise RuntimeError(
                f"Expected 1 owner account, found {len(users)}; aborting automated migration."
            )
        owner = users[0]

        new_org = db.get(Organization, target_org_id)
        if new_org is None:
            new_org = Organization(
                id=target_org_id,
                name=str(ws["name"]),
                slug=str(ws["slug"]),
                description=str(ws["description"]),
                disclaimer=str(ws["disclaimer"]),
                metadata_={"region": str(ws["region"]), "isDemo": False},
            )
            db.add(new_org)
            db.flush()

        mem = db.scalar(
            select(OrganizationMembership).where(
                OrganizationMembership.user_id == owner.id,
                OrganizationMembership.organization_id == target_org_id,
            )
        )
        if mem is None:
            db.add(
                OrganizationMembership(
                    id=f"mem_{secrets.token_urlsafe(9)}",
                    user_id=owner.id,
                    organization_id=target_org_id,
                    role="owner",
                )
            )

        now = utc_now()
        for sess in db.scalars(
            select(UserSession).where(UserSession.revoked_at.is_(None))
        ).all():
            sess.revoked_at = now
        db.execute(delete(LoginRateLimit))

        # Remove obsolete Nexora records in FK-safe order
        old_org_id = "org-nexora"
        db.execute(
            text(
                "DELETE FROM insight_evidence WHERE insight_id IN "
                "(SELECT id FROM memory_insights WHERE organization_id = :org)"
            ),
            {"org": old_org_id},
        )
        db.execute(
            text(
                "DELETE FROM event_entities WHERE event_id IN "
                "(SELECT id FROM events WHERE organization_id = :org)"
            ),
            {"org": old_org_id},
        )
        db.execute(
            text(
                "DELETE FROM relationship_evidence WHERE relationship_id IN "
                "(SELECT id FROM relationships WHERE organization_id = :org)"
            ),
            {"org": old_org_id},
        )
        db.execute(
            text(
                "DELETE FROM source_chunks WHERE source_id IN "
                "(SELECT id FROM sources WHERE organization_id = :org)"
            ),
            {"org": old_org_id},
        )
        for tbl in (
            "memory_insights",
            "events",
            "relationships",
            "sources",
            "entities",
            "organization_memberships",
        ):
            db.execute(
                text(f"DELETE FROM {tbl} WHERE organization_id = :org"),
                {"org": old_org_id},
            )
        db.execute(
            text("DELETE FROM organizations WHERE id = :org"),
            {"org": old_org_id},
        )
        db.commit()

        summary_1 = import_case_study(db, verify_raw=True)
        summary_2 = import_case_study(db, verify_raw=False)
        print("IMPORT_1:", summary_1)
        print("IMPORT_2_IDEMPOTENT:", summary_2)

    with engine.connect() as conn:
        for tbl in (
            "organizations",
            "entities",
            "relationships",
            "sources",
            "source_chunks",
            "relationship_evidence",
            "events",
            "event_entities",
            "memory_insights",
            "insight_evidence",
            "users",
            "organization_memberships",
            "user_sessions",
            "login_rate_limits",
        ):
            cnt = conn.execute(text(f"SELECT count(*) FROM {tbl}")).scalar()
            print(f"FINAL {tbl}: {cnt}")
        orgs = [
            dict(r._mapping)
            for r in conn.execute(text("SELECT id, name FROM organizations"))
        ]
        mems = [
            dict(r._mapping)
            for r in conn.execute(
                text("SELECT user_id, organization_id, role FROM organization_memberships")
            )
        ]
        active_sess = conn.execute(
            text("SELECT count(*) FROM user_sessions WHERE revoked_at IS NULL")
        ).scalar()
        print("ORGS:", orgs)
        print("MEMBERSHIPS:", mems)
        print("ACTIVE_SESSIONS:", active_sess)
    engine.dispose()


if __name__ == "__main__":
    main()
