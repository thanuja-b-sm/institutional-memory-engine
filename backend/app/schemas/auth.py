"""Pydantic schemas for authentication, user memberships, and session management."""

from typing import Literal

from pydantic import Field

from app.models.auth import MembershipRole
from app.schemas.base import CamelModel


class LoginRequest(CamelModel):
    """Email and password credentials for session login."""

    email: str = Field(min_length=1, max_length=320)
    password: str = Field(min_length=1, max_length=512)


class OrganizationMembershipSchema(CamelModel):
    """Organization workspace membership visible to the authenticated user."""

    organization_id: str
    organization_name: str
    organization_subtitle: str
    is_demo: bool = False
    is_empty: bool | None = None
    region: str = ""
    role: MembershipRole


class AuthUserSchema(CamelModel):
    """Authenticated user profile and organization memberships (no password hash)."""

    id: str
    email: str
    full_name: str
    is_active: bool
    memberships: list[OrganizationMembershipSchema]


class AuthSessionResponse(CamelModel):
    """Response returned on successful login and session restoration (/auth/me)."""

    user: AuthUserSchema
    csrf_token: str


class SessionRecordSchema(CamelModel):
    """Sanitized active session metadata (no token or CSRF hashes)."""

    id: str
    created_at: str
    last_seen_at: str
    idle_expires_at: str
    absolute_expires_at: str
    user_agent: str | None = None
    is_current: bool


class SessionListResponse(CamelModel):
    """Active sessions belonging to the authenticated user."""

    sessions: list[SessionRecordSchema]


class LogoutResponse(CamelModel):
    """Session logout/revocation status payload."""

    status: Literal["ok"] = "ok"
    revoked_count: int
