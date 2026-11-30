"""Server-managed PostgreSQL authentication, session lifecycle, rate limiting, and org RBAC."""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import secrets

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.security import (
    compute_rate_limit_key,
    constant_time_equals,
    derive_csrf_token,
    generate_opaque_token,
    hash_token,
    normalize_email,
    verify_dummy_password,
    verify_password,
)
from app.models.auth import (
    LoginRateLimit,
    MembershipRole,
    OrganizationMembership,
    User,
    UserSession,
)
from app.models.base import utc_now
from app.models.organization import Organization
from app.schemas.auth import (
    AuthSessionResponse,
    AuthUserSchema,
    OrganizationMembershipSchema,
    SessionRecordSchema,
)

READ_ROLES: frozenset[str] = frozenset({"owner", "admin", "member", "viewer"})
WRITE_ROLES: frozenset[str] = frozenset({"owner", "admin", "member"})


class AuthenticationError(Exception):
    """Base authentication failure (401)."""


class InvalidCredentialsError(AuthenticationError):
    """Generic credential failure that never leaks email existence or inactive status."""


class InvalidSessionError(AuthenticationError):
    """Missing, expired, revoked, or malformed session."""


class RateLimitExceededError(Exception):
    """Too many failed sign-in attempts within the active rate-limit window (429)."""

    def __init__(self, message: str, retry_after_seconds: int) -> None:
        super().__init__(message)
        self.retry_after_seconds = max(1, retry_after_seconds)


class AuthorizationError(PermissionError):
    """Authenticated user lacks organization membership or required role (403)."""


class AmbiguousOrganizationError(ValueError):
    """User has multiple memberships and omitted explicit organizationId (400)."""


class AuthenticationConfigurationError(RuntimeError):
    """Required authentication server configuration is missing."""


class SessionNotFoundError(LookupError):
    """Requested session does not exist or does not belong to the user (404)."""


@dataclass(frozen=True)
class AuthorizedMembership:
    """Validated user membership paired with organization display metadata."""

    organization_id: str
    organization_name: str
    organization_subtitle: str
    is_demo: bool
    is_empty: bool | None
    region: str
    role: MembershipRole


@dataclass
class AuthContext:
    """Resolved server-side session and membership context for an authenticated request."""

    user: User
    session: UserSession
    memberships: list[AuthorizedMembership]
    csrf_token: str

    @property
    def allowed_organization_ids(self) -> list[str]:
        return [m.organization_id for m in self.memberships]


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _format_iso(dt: datetime) -> str:
    return _ensure_utc(dt).isoformat().replace("+00:00", "Z")


def _resolve_pepper(settings: Settings) -> str:
    if settings.login_rate_limit_pepper is None:
        raise AuthenticationConfigurationError(
            "LOGIN_RATE_LIMIT_PEPPER is not configured."
        )
    pepper = settings.login_rate_limit_pepper.get_secret_value().strip()
    if not pepper:
        raise AuthenticationConfigurationError(
            "LOGIN_RATE_LIMIT_PEPPER must not be empty."
        )
    return pepper


def _clean_user_agent(user_agent: str | None) -> str | None:
    if not user_agent:
        return None
    cleaned = user_agent.strip()
    return cleaned[:512] if cleaned else None


def load_user_memberships(db: Session, user_id: str) -> list[AuthorizedMembership]:
    """Load organization memberships belonging to a user ordered consistently."""
    rows = db.execute(
        select(OrganizationMembership, Organization)
        .join(Organization, Organization.id == OrganizationMembership.organization_id)
        .where(OrganizationMembership.user_id == user_id)
        .order_by(Organization.created_at.asc(), Organization.id.asc())
    ).all()

    memberships: list[AuthorizedMembership] = []
    for membership, org in rows:
        meta = org.metadata_ or {}
        memberships.append(
            AuthorizedMembership(
                organization_id=org.id,
                organization_name=org.name,
                organization_subtitle=org.description or "",
                is_demo=bool(meta.get("isDemo", False)),
                is_empty=meta.get("isEmpty"),
                region=str(meta.get("region") or ""),
                role=membership.role,  # type: ignore[arg-type]
            )
        )
    return memberships


def serialize_auth_response(auth: AuthContext) -> AuthSessionResponse:
    """Build sanitized user + membership + derived CSRF payload (no password/session hashes)."""
    return AuthSessionResponse(
        user=AuthUserSchema(
            id=auth.user.id,
            email=auth.user.email,
            full_name=auth.user.full_name,
            is_active=auth.user.is_active,
            memberships=[
                OrganizationMembershipSchema(
                    organization_id=m.organization_id,
                    organization_name=m.organization_name,
                    organization_subtitle=m.organization_subtitle,
                    is_demo=m.is_demo,
                    is_empty=m.is_empty,
                    region=m.region,
                    role=m.role,
                )
                for m in auth.memberships
            ],
        ),
        csrf_token=auth.csrf_token,
    )


def _prune_stale_rate_limits(db: Session, now: datetime) -> None:
    cutoff = now - timedelta(hours=24)
    db.execute(delete(LoginRateLimit).where(LoginRateLimit.updated_at < cutoff))


def _record_login_failure(
    db: Session,
    rate_key: str,
    now: datetime,
    window: timedelta,
    max_failures: int,
) -> None:
    record = db.scalar(
        select(LoginRateLimit)
        .where(LoginRateLimit.rate_key == rate_key)
        .with_for_update()
    )
    if record is None:
        failed_count = 1
        blocked_until = now + window if failed_count >= max_failures else None
        db.add(
            LoginRateLimit(
                rate_key=rate_key,
                failed_count=failed_count,
                window_started_at=now,
                blocked_until=blocked_until,
                updated_at=now,
            )
        )
        return

    window_start = _ensure_utc(record.window_started_at)
    if window_start + window <= now:
        record.failed_count = 1
        record.window_started_at = now
        record.blocked_until = now + window if 1 >= max_failures else None
        record.updated_at = now
        return

    record.failed_count += 1
    if record.failed_count >= max_failures:
        record.blocked_until = window_start + window
    record.updated_at = now


def authenticate_and_create_session(
    db: Session,
    *,
    email: str,
    password: str,
    settings: Settings,
    user_agent: str | None = None,
    now: datetime | None = None,
) -> tuple[AuthContext, str]:
    """Authenticate credentials, enforce rate limiting, and create an opaque PostgreSQL session."""
    current_time = _ensure_utc(now or utc_now())
    normalized = normalize_email(email)
    pepper = _resolve_pepper(settings)
    rate_key = compute_rate_limit_key(normalized, pepper)
    window = timedelta(minutes=settings.login_rate_limit_window_minutes)
    max_failures = settings.login_rate_limit_max_failures

    _prune_stale_rate_limits(db, current_time)

    limit_row = db.scalar(
        select(LoginRateLimit)
        .where(LoginRateLimit.rate_key == rate_key)
        .with_for_update()
    )
    if limit_row is not None:
        window_start = _ensure_utc(limit_row.window_started_at)
        if window_start + window <= current_time:
            limit_row.failed_count = 0
            limit_row.blocked_until = None
            limit_row.window_started_at = current_time
            limit_row.updated_at = current_time
        elif limit_row.blocked_until is not None:
            blocked_until = _ensure_utc(limit_row.blocked_until)
            if blocked_until > current_time:
                db.commit()
                retry_seconds = int((blocked_until - current_time).total_seconds())
                raise RateLimitExceededError(
                    "Too many failed sign-in attempts. Please try again later.",
                    retry_after_seconds=retry_seconds,
                )

    user = db.scalar(select(User).where(User.email == normalized))
    if user is None:
        verify_dummy_password(password)
        _record_login_failure(db, rate_key, current_time, window, max_failures)
        db.commit()
        raise InvalidCredentialsError("Invalid email or password.")

    password_valid = verify_password(password, user.password_hash)
    if not password_valid or not user.is_active:
        _record_login_failure(db, rate_key, current_time, window, max_failures)
        db.commit()
        raise InvalidCredentialsError("Invalid email or password.")

    # Reset throttle bucket on successful authentication
    db.execute(delete(LoginRateLimit).where(LoginRateLimit.rate_key == rate_key))

    raw_session_token = generate_opaque_token()
    derived_csrf = derive_csrf_token(raw_session_token)
    idle_delta = timedelta(hours=settings.session_idle_hours)
    absolute_expires_at = current_time + timedelta(days=settings.session_absolute_days)
    idle_expires_at = min(current_time + idle_delta, absolute_expires_at)

    session_row = UserSession(
        id=f"sess_{secrets.token_urlsafe(12)}",
        user_id=user.id,
        token_hash=hash_token(raw_session_token),
        csrf_token_hash=hash_token(derived_csrf),
        created_at=current_time,
        last_seen_at=current_time,
        idle_expires_at=idle_expires_at,
        absolute_expires_at=absolute_expires_at,
        revoked_at=None,
        user_agent=_clean_user_agent(user_agent),
    )
    db.add(session_row)
    db.commit()
    db.refresh(session_row)

    memberships = load_user_memberships(db, user.id)
    context = AuthContext(
        user=user,
        session=session_row,
        memberships=memberships,
        csrf_token=derived_csrf,
    )
    return context, raw_session_token


def validate_and_refresh_session(
    db: Session,
    *,
    raw_session_token: str | None,
    settings: Settings,
    now: datetime | None = None,
) -> AuthContext:
    """Validate opaque cookie token, check idle/absolute limits, and refresh idle timeout."""
    if not raw_session_token or not raw_session_token.strip():
        raise InvalidSessionError("Authentication required.")

    current_time = _ensure_utc(now or utc_now())
    token_hash = hash_token(raw_session_token)
    session_row = db.scalar(
        select(UserSession).where(UserSession.token_hash == token_hash)
    )
    if session_row is None or session_row.revoked_at is not None:
        raise InvalidSessionError("Authentication required.")

    idle_expires = _ensure_utc(session_row.idle_expires_at)
    abs_expires = _ensure_utc(session_row.absolute_expires_at)
    if current_time >= idle_expires or current_time >= abs_expires:
        raise InvalidSessionError("Session expired. Please sign in again.")

    user = db.get(User, session_row.user_id)
    if user is None or not user.is_active:
        raise InvalidSessionError("Authentication required.")

    # Derive the stable session-bound CSRF token without mutating csrf_token_hash
    derived_csrf = derive_csrf_token(raw_session_token)
    if not constant_time_equals(hash_token(derived_csrf), session_row.csrf_token_hash):
        raise InvalidSessionError("Invalid session state.")

    idle_delta = timedelta(hours=settings.session_idle_hours)
    session_row.last_seen_at = current_time
    session_row.idle_expires_at = min(current_time + idle_delta, abs_expires)
    db.commit()
    db.refresh(session_row)

    memberships = load_user_memberships(db, user.id)
    return AuthContext(
        user=user,
        session=session_row,
        memberships=memberships,
        csrf_token=derived_csrf,
    )


def verify_submitted_csrf_token(auth: AuthContext, submitted_token: str | None) -> bool:
    """Validate client X-CSRF-Token header in constant time against stored hash."""
    if not submitted_token:
        return False
    submitted_hash = hash_token(submitted_token.strip())
    return constant_time_equals(submitted_hash, auth.session.csrf_token_hash)


def revoke_current_session(
    db: Session,
    auth: AuthContext,
    *,
    now: datetime | None = None,
) -> int:
    """Immediately revoke the authenticated session."""
    current_time = _ensure_utc(now or utc_now())
    if auth.session.revoked_at is not None:
        return 0
    auth.session.revoked_at = current_time
    db.commit()
    return 1


def revoke_session_by_id(
    db: Session,
    auth: AuthContext,
    session_id: str,
    *,
    now: datetime | None = None,
) -> int:
    """Revoke one active session belonging strictly to the current user."""
    current_time = _ensure_utc(now or utc_now())
    target = db.scalar(
        select(UserSession).where(
            UserSession.id == session_id,
            UserSession.user_id == auth.user.id,
        )
    )
    if target is None:
        raise SessionNotFoundError("Session not found.")
    if target.revoked_at is None:
        target.revoked_at = current_time
        db.commit()
        return 1
    return 0


def revoke_all_user_sessions(
    db: Session,
    auth: AuthContext,
    *,
    now: datetime | None = None,
) -> int:
    """Revoke every active session belonging to the authenticated user."""
    current_time = _ensure_utc(now or utc_now())
    active_sessions = list(
        db.scalars(
            select(UserSession).where(
                UserSession.user_id == auth.user.id,
                UserSession.revoked_at.is_(None),
            )
        ).all()
    )
    for sess in active_sessions:
        sess.revoked_at = current_time
    db.commit()
    return len(active_sessions)


def list_user_sessions(
    db: Session,
    auth: AuthContext,
    *,
    now: datetime | None = None,
) -> list[SessionRecordSchema]:
    """List non-revoked, non-expired sessions for the authenticated user."""
    current_time = _ensure_utc(now or utc_now())
    rows = list(
        db.scalars(
            select(UserSession)
            .where(
                UserSession.user_id == auth.user.id,
                UserSession.revoked_at.is_(None),
                UserSession.idle_expires_at > current_time,
                UserSession.absolute_expires_at > current_time,
            )
            .order_by(UserSession.last_seen_at.desc(), UserSession.created_at.desc())
        ).all()
    )
    return [
        SessionRecordSchema(
            id=row.id,
            created_at=_format_iso(row.created_at),
            last_seen_at=_format_iso(row.last_seen_at),
            idle_expires_at=_format_iso(row.idle_expires_at),
            absolute_expires_at=_format_iso(row.absolute_expires_at),
            user_agent=row.user_agent,
            is_current=(row.id == auth.session.id),
        )
        for row in rows
    ]


def authorize_organization_access(
    auth: AuthContext,
    requested_org_id: str | None = None,
    *,
    allowed_roles: frozenset[str] = READ_ROLES,
) -> AuthorizedMembership:
    """Verify active organization membership and RBAC role; prevent existence leaks."""
    if not auth.memberships:
        raise AuthorizationError("Access denied for the requested organization.")

    cleaned_org_id = requested_org_id.strip() if requested_org_id else None
    selected: AuthorizedMembership | None = None

    if cleaned_org_id:
        for membership in auth.memberships:
            if membership.organization_id == cleaned_org_id:
                selected = membership
                break
        if selected is None:
            raise AuthorizationError("Access denied for the requested organization.")
    else:
        if len(auth.memberships) == 1:
            selected = auth.memberships[0]
        else:
            raise AmbiguousOrganizationError(
                "Multiple organization memberships exist; specify organizationId explicitly."
            )

    if selected.role not in allowed_roles:
        raise AuthorizationError(
            "You do not have permission to perform this action in this organization."
        )

    return selected
