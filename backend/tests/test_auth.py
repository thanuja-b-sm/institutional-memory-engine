"""Comprehensive integration & security tests for AUTH-01 authentication, CSRF, sessions, RBAC, and CLI."""

from collections.abc import Generator
from datetime import timedelta
from urllib.parse import urlparse, urlunparse

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import REPO_ROOT, Settings, get_settings
from app.core.database import get_db
from app.core.security import (
    compute_rate_limit_key,
    derive_csrf_token,
    hash_password,
    hash_token,
)
from app.create_user import main as create_user_cli_main
from app.create_workspace import create_workspace
from app.main import create_application
from app.models import (
    Entity,
    LoginRateLimit,
    MemoryInsight,
    Organization,
    OrganizationMembership,
    User,
    UserSession,
)
from app.models.base import utc_now
from tests.fixtures import seed_test_workspace
from app.services.auth_service import validate_and_refresh_session

TRUSTED_ORIGIN = "http://127.0.0.1:5173"
UNTRUSTED_ORIGIN = "https://evil.example.com"
TEST_PEPPER = "dedicated-test-pepper-value-do-not-use-in-prod"
STRONG_PASSWORD = "correct-horse-battery-staple-99"


def _resolve_test_db_url() -> str:
    settings = Settings()
    if settings.test_database_url is not None:
        url = settings.test_database_url.get_secret_value()
    elif settings.database_url is not None:
        raw = settings.database_url.get_secret_value()
        parsed = urlparse(raw)
        db_name = parsed.path.lstrip("/")
        if not db_name.endswith("_test"):
            db_name = f"{db_name}_test"
        url = urlunparse(parsed._replace(path=f"/{db_name}"))
    else:
        pytest.fail("DATABASE_URL or TEST_DATABASE_URL must be configured.")

    final_db = urlparse(url).path.lstrip("/")
    assert final_db.endswith("_test"), f"Refusing to run auth tests against non-test DB '{final_db}'."
    return url


@pytest.fixture(scope="module")
def auth_test_db_url() -> str:
    url = _resolve_test_db_url()
    alembic_cfg = Config(str(REPO_ROOT / "backend" / "alembic.ini"))
    alembic_cfg.set_main_option("sqlalchemy.url", url)
    command.upgrade(alembic_cfg, "head")
    return url


@pytest.fixture
def auth_env(
    auth_test_db_url: str,
) -> Generator[tuple[TestClient, sessionmaker[Session], Settings], None, None]:
    engine = create_engine(auth_test_db_url, pool_pre_ping=True, future=True)
    with engine.begin() as conn:
        conn.execute(
            text(
                "TRUNCATE TABLE login_rate_limits, user_sessions, organization_memberships, "
                "users, insight_evidence, event_entities, relationship_evidence, "
                "source_chunks, memory_insights, events, relationships, sources, "
                "entities, organizations RESTART IDENTITY CASCADE"
            )
        )

    session_factory = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )
    with session_factory() as session:
        with session.begin():
            seed_test_workspace(session)
            session.add(
                Organization(
                    id="org-other",
                    name="Other Tenant Corp",
                    slug="other-tenant",
                    description="Isolated workspace",
                    metadata_={"isEmpty": False, "region": "Berlin, DE"},
                )
            )
            session.flush()
            session.add(
                Entity(
                    id="OTH-E1",
                    organization_id="org-other",
                    type="decision",
                    name="Isolated Decision",
                    code="OTH-E1",
                    department="Finance",
                    metadata_={},
                )
            )
            session.add(
                MemoryInsight(
                    id="OTH-INS-1",
                    organization_id="org-other",
                    type="Assumption Drift",
                    status="open",
                    severity="low",
                    title="Isolated Insight",
                    description="Isolated",
                    metadata_={},
                )
            )
            session.flush()

            session.add_all(
                [
                    User(
                        id="usr-owner",
                        email="owner@alpha.test",
                        full_name="Alex Taylor",
                        password_hash=hash_password(STRONG_PASSWORD),
                        is_active=True,
                    ),
                    User(
                        id="usr-member",
                        email="member@alpha.test",
                        full_name="Samira Patel",
                        password_hash=hash_password(STRONG_PASSWORD),
                        is_active=True,
                    ),
                    User(
                        id="usr-viewer",
                        email="viewer@alpha.test",
                        full_name="Taylor Brooks",
                        password_hash=hash_password(STRONG_PASSWORD),
                        is_active=True,
                    ),
                    User(
                        id="usr-inactive",
                        email="inactive@alpha.test",
                        full_name="Inactive User",
                        password_hash=hash_password(STRONG_PASSWORD),
                        is_active=False,
                    ),
                    User(
                        id="usr-multi",
                        email="multi@alpha.test",
                        full_name="Multi Org User",
                        password_hash=hash_password(STRONG_PASSWORD),
                        is_active=True,
                    ),
                ]
            )
            session.flush()
            session.add_all(
                [
                    OrganizationMembership(
                        id="mem-owner",
                        user_id="usr-owner",
                        organization_id="org-alpha-test",
                        role="owner",
                    ),
                    OrganizationMembership(
                        id="mem-member",
                        user_id="usr-member",
                        organization_id="org-alpha-test",
                        role="member",
                    ),
                    OrganizationMembership(
                        id="mem-viewer",
                        user_id="usr-viewer",
                        organization_id="org-alpha-test",
                        role="viewer",
                    ),
                    OrganizationMembership(
                        id="mem-multi-1",
                        user_id="usr-multi",
                        organization_id="org-alpha-test",
                        role="member",
                    ),
                    OrganizationMembership(
                        id="mem-multi-2",
                        user_id="usr-multi",
                        organization_id="org-other",
                        role="owner",
                    ),
                ]
            )

    test_settings = Settings(
        _env_file=None,
        database_url=auth_test_db_url,
        login_rate_limit_pepper=TEST_PEPPER,
        app_env="development",
    )
    app = create_application(test_settings)

    def override_get_db() -> Generator[Session, None, None]:
        with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_settings] = lambda: test_settings

    with TestClient(app) as client:
        yield client, session_factory, test_settings

    engine.dispose()


def _login(
    client: TestClient,
    email: str,
    password: str = STRONG_PASSWORD,
    *,
    origin: str = TRUSTED_ORIGIN,
    user_agent: str = "pytest-browser/1.0",
):
    return client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
        headers={"Origin": origin, "User-Agent": user_agent},
    )


def test_anonymous_access_rejected_across_business_endpoints(
    auth_env: tuple[TestClient, sessionmaker[Session], Settings],
) -> None:
    """1. Anonymous requests to all business endpoints return 401 while health stays public."""
    client, _, _ = auth_env

    assert client.get("/api/v1/health").status_code == 200
    assert client.get("/api/v1/health/ready").status_code == 200

    for path in [
        "/api/v1/auth/me",
        "/api/v1/auth/sessions",
        "/api/v1/organization",
        "/api/v1/overview",
        "/api/v1/graph",
        "/api/v1/graph/ENT-1",
        "/api/v1/graph/ENT-1/neighborhood",
        "/api/v1/sources",
        "/api/v1/timeline",
        "/api/v1/insights",
    ]:
        res = client.get(path)
        assert res.status_code == 401, f"Expected 401 for GET {path}, got {res.status_code}"

    for method, path in [
        ("PATCH", "/api/v1/insights/INS-1"),
        ("POST", "/api/v1/sources/upload"),
        ("POST", "/api/v1/memory/ask"),
    ]:
        res = client.request(method, path, headers={"Origin": TRUSTED_ORIGIN})
        assert res.status_code == 401


def test_login_cookie_attributes_no_secrets_and_multi_tab_me(
    auth_env: tuple[TestClient, sessionmaker[Session], Settings],
) -> None:
    """2, 5, 6, 7. Valid login sets HttpOnly cookie, hides hashes, derives stable multi-tab CSRF."""
    client, session_factory, settings = auth_env

    # Case-insensitive email normalization works
    res = _login(client, "  OWNER@Alpha.Test ")
    assert res.status_code == 200
    assert res.headers.get("cache-control") == "no-store"

    body = res.json()
    assert body["user"]["email"] == "owner@alpha.test"
    assert body["user"]["fullName"] == "Alex Taylor"
    assert "passwordHash" not in body["user"]
    assert "password_hash" not in body["user"]
    csrf_token = body["csrfToken"]
    assert len(csrf_token) == 64

    set_cookie = res.headers.get("set-cookie", "")
    assert "ime_session=" in set_cookie
    assert "HttpOnly" in set_cookie
    assert "SameSite=lax" in set_cookie or "SameSite=Lax" in set_cookie
    assert "Path=/" in set_cookie
    assert "Domain=" not in set_cookie
    assert "Secure;" not in set_cookie  # local HTTP development

    raw_cookie_token = client.cookies.get(settings.session_cookie_name)
    assert raw_cookie_token is not None

    # Raw session token and raw CSRF token are never stored in DB
    with session_factory() as db:
        sess = db.scalar(select(UserSession).where(UserSession.user_id == "usr-owner"))
        assert sess is not None
        assert sess.token_hash != raw_cookie_token
        assert sess.token_hash == hash_token(raw_cookie_token)
        assert sess.csrf_token_hash != csrf_token
        assert sess.csrf_token_hash == hash_token(csrf_token)
        stored_csrf_hash = sess.csrf_token_hash

    # /auth/me derives the exact same CSRF token across repeated calls/tabs without DB mutation
    me_1 = client.get("/api/v1/auth/me")
    me_2 = client.get("/api/v1/auth/me")
    assert me_1.status_code == 200 and me_2.status_code == 200
    assert me_1.headers.get("cache-control") == "no-store"
    assert me_1.json()["csrfToken"] == csrf_token
    assert me_2.json()["csrfToken"] == csrf_token
    assert csrf_token == derive_csrf_token(raw_cookie_token)

    with session_factory() as db:
        sess = db.scalar(select(UserSession).where(UserSession.user_id == "usr-owner"))
        assert sess is not None and sess.csrf_token_hash == stored_csrf_hash

    # Production setting enforces Secure=True cookie flag
    prod_settings = Settings(
        _env_file=None,
        app_env="production",
        app_public_origin="https://memory.example.com",
        login_rate_limit_pepper=TEST_PEPPER,
        database_url=settings.database_url,
    )
    prod_app = create_application(prod_settings)
    prod_app.dependency_overrides[get_db] = client.app.dependency_overrides[get_db]
    prod_app.dependency_overrides[get_settings] = lambda: prod_settings
    with TestClient(prod_app, base_url="https://memory.example.com") as prod_client:
        prod_res = prod_client.post(
            "/api/v1/auth/login",
            json={"email": "owner@alpha.test", "password": STRONG_PASSWORD},
            headers={"Origin": "https://memory.example.com"},
        )
        assert prod_res.status_code == 200
        assert "Secure" in prod_res.headers.get("set-cookie", "")


def test_invalid_inactive_and_hmac_rate_limiting(
    auth_env: tuple[TestClient, sessionmaker[Session], Settings],
) -> None:
    """3, 4. Invalid/inactive credentials return identical 401; 5 failures trigger HMAC 15-min throttle."""
    client, session_factory, _ = auth_env

    wrong_pw_res = _login(client, "owner@alpha.test", "wrong-password-1")
    missing_user_res = _login(client, "nobody@alpha.test", "wrong-password-1")
    inactive_res = _login(client, "inactive@alpha.test", STRONG_PASSWORD)

    assert wrong_pw_res.status_code == 401
    assert missing_user_res.status_code == 401
    assert inactive_res.status_code == 401
    assert wrong_pw_res.json() == missing_user_res.json() == inactive_res.json() == {
        "detail": "Invalid email or password."
    }

    # Verify rate-limit row uses HMAC-SHA256(pepper, email), never raw email or plain SHA-256
    with session_factory() as db:
        expected_key = compute_rate_limit_key("owner@alpha.test", TEST_PEPPER)
        bucket = db.get(LoginRateLimit, expected_key)
        assert bucket is not None
        assert bucket.failed_count == 1
        assert bucket.rate_key != "owner@alpha.test"
        assert bucket.rate_key != hash_token("owner@alpha.test")

    # 4 more wrong attempts (total 5) succeed up to 5th failure, 6th is blocked with 429
    for _ in range(4):
        assert _login(client, "owner@alpha.test", "wrong-password").status_code == 401

    blocked = _login(client, "owner@alpha.test", STRONG_PASSWORD)
    assert blocked.status_code == 429
    assert blocked.headers.get("retry-after") is not None

    # Different email still resets on success after 4 failures
    for _ in range(4):
        assert _login(client, "member@alpha.test", "wrong-password").status_code == 401
    success = _login(client, "member@alpha.test", STRONG_PASSWORD)
    assert success.status_code == 200
    with session_factory() as db:
        member_key = compute_rate_limit_key("member@alpha.test", TEST_PEPPER)
        assert db.get(LoginRateLimit, member_key) is None


def test_csrf_and_origin_enforcement(
    auth_env: tuple[TestClient, sessionmaker[Session], Settings],
) -> None:
    """8, 9, 10. Missing/wrong CSRF and missing/untrusted Origin are rejected with 403."""
    client, _, _ = auth_env

    # Untrusted or missing Origin rejected on login
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"email": "owner@alpha.test", "password": STRONG_PASSWORD},
        ).status_code
        == 403
    )
    assert (
        _login(client, "owner@alpha.test", origin=UNTRUSTED_ORIGIN).status_code == 403
    )

    login_res = _login(client, "owner@alpha.test")
    csrf = login_res.json()["csrfToken"]

    # Missing CSRF token rejected
    assert (
        client.patch(
            "/api/v1/insights/INS-1",
            json={"status": "reviewed"},
            headers={"Origin": TRUSTED_ORIGIN},
        ).status_code
        == 403
    )

    # Incorrect CSRF token rejected
    assert (
        client.patch(
            "/api/v1/insights/INS-1",
            json={"status": "reviewed"},
            headers={"Origin": TRUSTED_ORIGIN, "X-CSRF-Token": "wrong-token"},
        ).status_code
        == 403
    )

    # Untrusted Origin rejected even with valid CSRF token
    assert (
        client.patch(
            "/api/v1/insights/INS-1",
            json={"status": "reviewed"},
            headers={"Origin": UNTRUSTED_ORIGIN, "X-CSRF-Token": csrf},
        ).status_code
        == 403
    )

    # Missing Origin rejected even with valid CSRF token
    assert (
        client.post(
            "/api/v1/auth/logout",
            headers={"X-CSRF-Token": csrf},
        ).status_code
        == 403
    )


def test_session_idle_and_absolute_expiration_and_revocation_lifecycle(
    auth_env: tuple[TestClient, sessionmaker[Session], Settings],
) -> None:
    """11-17. Idle/absolute expiry, logout, session listing, cross-user protection, logout-all."""
    client_user1, session_factory, settings = auth_env
    login_1 = _login(client_user1, "owner@alpha.test", user_agent="DeviceOne/1.0")
    assert login_1.status_code == 200
    csrf_1 = login_1.json()["csrfToken"]
    token_1 = client_user1.cookies.get(settings.session_cookie_name)
    assert token_1 is not None

    # Open second browser session for the same user
    with TestClient(client_user1.app) as client_user1_b:
        login_2 = _login(client_user1_b, "owner@alpha.test", user_agent="DeviceTwo/2.0")
        assert login_2.status_code == 200

        sessions_res = client_user1.get("/api/v1/auth/sessions")
        assert sessions_res.status_code == 200
        sess_items = sessions_res.json()["sessions"]
        assert len(sess_items) == 2
        assert sum(1 for s in sess_items if s["isCurrent"]) == 1
        other_sess = next(s for s in sess_items if not s["isCurrent"])
        assert other_sess["userAgent"] == "DeviceTwo/2.0"

        # Another user cannot list or revoke usr-owner's sessions
        with TestClient(client_user1.app) as client_member:
            m_login = _login(client_member, "member@alpha.test")
            m_csrf = m_login.json()["csrfToken"]
            m_sessions = client_member.get("/api/v1/auth/sessions").json()["sessions"]
            assert len(m_sessions) == 1
            assert (
                client_member.delete(
                    f"/api/v1/auth/sessions/{other_sess['id']}",
                    headers={"Origin": TRUSTED_ORIGIN, "X-CSRF-Token": m_csrf},
                ).status_code
                == 404
            )

        # User1 revokes DeviceTwo session and DeviceTwo is immediately locked out
        revoke_res = client_user1.delete(
            f"/api/v1/auth/sessions/{other_sess['id']}",
            headers={"Origin": TRUSTED_ORIGIN, "X-CSRF-Token": csrf_1},
        )
        assert revoke_res.status_code == 200
        assert client_user1_b.get("/api/v1/organization").status_code == 401

    # Idle expiration (12h) and absolute expiration (7d) check
    now = utc_now()
    with session_factory() as db:
        ctx = validate_and_refresh_session(
            db,
            raw_session_token=token_1,
            settings=settings,
            now=now + timedelta(hours=11),
        )
        # Idle was refreshed, absolute expiration never extended beyond original 7d
        assert ctx.session.absolute_expires_at <= now + timedelta(days=7, seconds=1)

        with pytest.raises(Exception):
            validate_and_refresh_session(
                db,
                raw_session_token=token_1,
                settings=settings,
                now=now + timedelta(days=7, minutes=1),
            )

    # Simulate idle expiry in DB -> HTTP 401
    with session_factory() as db:
        with db.begin():
            sess = db.scalar(
                select(UserSession).where(UserSession.token_hash == hash_token(token_1))
            )
            assert sess is not None
            sess.idle_expires_at = utc_now() - timedelta(minutes=1)
    assert client_user1.get("/api/v1/overview").status_code == 401

    # Logout and logout-all invalidate sessions immediately
    login_a = _login(client_user1, "owner@alpha.test")
    csrf_a = login_a.json()["csrfToken"]
    logout_res = client_user1.post(
        "/api/v1/auth/logout",
        headers={"Origin": TRUSTED_ORIGIN, "X-CSRF-Token": csrf_a},
    )
    assert logout_res.status_code == 200
    assert client_user1.get("/api/v1/auth/me").status_code == 401

    with TestClient(client_user1.app) as client_b:
        l1 = _login(client_user1, "owner@alpha.test")
        _login(client_b, "owner@alpha.test")
        res_all = client_user1.post(
            "/api/v1/auth/logout-all",
            headers={"Origin": TRUSTED_ORIGIN, "X-CSRF-Token": l1.json()["csrfToken"]},
        )
        assert res_all.status_code == 200
        # Revokes idle-expired (still unrevoked) token_1 plus the two newly opened sessions
        assert res_all.json()["revokedCount"] == 3
        assert client_user1.get("/api/v1/organization").status_code == 401
        assert client_b.get("/api/v1/organization").status_code == 401


def test_rbac_and_organization_scoping_rules(
    auth_env: tuple[TestClient, sessionmaker[Session], Settings],
) -> None:
    """18, 19, 20, 21. Viewer vs member insight mutation + strict multi-org membership enforcement."""
    client, _, _ = auth_env

    # Viewer can read, cannot update insights or call mutation endpoints
    v_login = _login(client, "viewer@alpha.test")
    v_csrf = v_login.json()["csrfToken"]
    assert client.get("/api/v1/insights").status_code == 200
    assert (
        client.patch(
            "/api/v1/insights/INS-1",
            json={"status": "reviewed"},
            headers={"Origin": TRUSTED_ORIGIN, "X-CSRF-Token": v_csrf},
        ).status_code
        == 403
    )

    # Single-org member cannot bypass org check using org-other ID or org-other record IDs
    assert client.get("/api/v1/graph?organizationId=org-other").status_code == 403
    assert client.get("/api/v1/graph?organizationId=org-nonexistent").status_code == 403
    assert client.get("/api/v1/graph/OTH-E1").status_code == 404
    assert (
        client.patch(
            "/api/v1/insights/OTH-INS-1",
            json={"status": "reviewed"},
            headers={"Origin": TRUSTED_ORIGIN, "X-CSRF-Token": v_csrf},
        ).status_code
        == 403
    )

    # Member CAN update insights on authorized org
    with TestClient(client.app) as m_client:
        m_login = _login(m_client, "member@alpha.test")
        m_csrf = m_login.json()["csrfToken"]
        patch_res = m_client.patch(
            "/api/v1/insights/INS-1",
            json={"status": "reviewed"},
            headers={"Origin": TRUSTED_ORIGIN, "X-CSRF-Token": m_csrf},
        )
        assert patch_res.status_code == 200
        assert patch_res.json()["reviewedBy"] == "Samira Patel"

    # Multi-membership user must pass explicit organizationId; only sees authorized orgs
    with TestClient(client.app) as multi_client:
        _login(multi_client, "multi@alpha.test")
        assert multi_client.get("/api/v1/graph").status_code == 400
        ov_res = multi_client.get("/api/v1/overview?organizationId=org-other")
        assert ov_res.status_code == 200
        ov = ov_res.json()
        assert ov["organization"]["id"] == "org-other"
        assert {o["id"] for o in ov["organizations"]} == {"org-alpha-test", "org-other"}
        assert [e["id"] for e in ov["entities"]] == ["OTH-E1"]


def test_account_provisioning_cli_validation_and_creation(
    auth_env: tuple[TestClient, sessionmaker[Session], Settings],
) -> None:
    """22. CLI creates valid Argon2id user, rejects duplicate emails, weak passwords, and invalid org/role."""
    _, session_factory, _ = auth_env

    # Reject short password (<12 chars)
    prompts_short = iter(["short123", "short123"])
    assert (
        create_user_cli_main(
            [
                "--email",
                "newuser@alpha.test",
                "--name",
                "New User",
                "--org",
                "org-alpha-test",
                "--role",
                "member",
            ],
            prompt_fn=lambda _: next(prompts_short),
            session_factory=session_factory,
        )
        == 1
    )

    # Reject unknown organization
    prompts_bad_org = iter([STRONG_PASSWORD, STRONG_PASSWORD])
    assert (
        create_user_cli_main(
            [
                "--email",
                "newuser@alpha.test",
                "--name",
                "New User",
                "--org",
                "org-does-not-exist",
                "--role",
                "member",
            ],
            prompt_fn=lambda _: next(prompts_bad_org),
            session_factory=session_factory,
        )
        == 1
    )

    # Create valid account
    prompts_ok = iter([STRONG_PASSWORD, STRONG_PASSWORD])
    assert (
        create_user_cli_main(
            [
                "--email",
                "CLI.User@Alpha.Test",
                "--name",
                "CLI Provisioned",
                "--org",
                "org-alpha-test",
                "--role",
                "admin",
            ],
            prompt_fn=lambda _: next(prompts_ok),
            session_factory=session_factory,
        )
        == 0
    )

    with session_factory() as db:
        created = db.scalar(select(User).where(User.email == "cli.user@alpha.test"))
        assert created is not None
        assert created.password_hash.startswith("$argon2")
        membership = db.scalar(
            select(OrganizationMembership).where(OrganizationMembership.user_id == created.id)
        )
        assert membership is not None and membership.role == "admin"

    # Reject duplicate email cleanly
    prompts_dup = iter([STRONG_PASSWORD, STRONG_PASSWORD])
    assert (
        create_user_cli_main(
            [
                "--email",
                "cli.user@alpha.test",
                "--name",
                "Duplicate",
                "--org",
                "org-alpha-test",
                "--role",
                "viewer",
            ],
            prompt_fn=lambda _: next(prompts_dup),
            session_factory=session_factory,
        )
        == 1
    )


def test_create_workspace_links_an_existing_owner_without_importing_records(auth_env):
    client, session_factory, _ = auth_env

    with session_factory() as db:
        with pytest.raises(ValueError, match="No active account"):
            create_workspace(db, name="Missing owner", slug="missing-owner", owner_email="inactive@alpha.test")
        assert db.get(Organization, "org-missing-owner") is None

    with session_factory() as db:
        workspace_id = create_workspace(db, name="Records team", slug="records-team", owner_email="OWNER@ALPHA.TEST")
        assert workspace_id == "org-records-team"

    with session_factory() as db:
        with pytest.raises(ValueError, match="already in use"):
            create_workspace(db, name="Duplicate", slug="records-team")

    login = _login(client, "owner@alpha.test")
    assert login.status_code == 200
    membership = next(item for item in login.json()["user"]["memberships"] if item["organizationId"] == workspace_id)
    assert membership["role"] == "owner"
    workspace = client.get("/api/v1/workspace", params={"organizationId": workspace_id}).json()
    assert workspace["organization"]["name"] == "Records team"
    assert workspace["sources"] == workspace["insights"] == []
