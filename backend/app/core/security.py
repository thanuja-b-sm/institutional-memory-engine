"""Cryptographic utilities for Argon2id password hashing, opaque tokens, and HMAC CSRF/rate-limit keys."""

import hashlib
import hmac
import secrets

from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher

CSRF_TOKEN_CONTEXT = b"ime-csrf-token-v1"

_password_hasher = PasswordHash((Argon2Hasher(),))
_DUMMY_PASSWORD_HASH: str = _password_hasher.hash("dummy-timing-equalization-secret")


def normalize_email(email: str) -> str:
    """Normalize an email address to trimmed lowercase."""
    return email.strip().lower()


def hash_password(password: str) -> str:
    """Hash a plaintext password using Argon2id."""
    return _password_hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    """Verify a plaintext password against an Argon2id hash."""
    try:
        return _password_hasher.verify(password, password_hash)
    except Exception:
        return False


def verify_dummy_password(password: str) -> None:
    """Perform a dummy Argon2id check to equalize timing for nonexistent/inactive users."""
    verify_password(password, _DUMMY_PASSWORD_HASH)


def generate_opaque_token() -> str:
    """Generate a high-entropy URL-safe cryptographic token."""
    return secrets.token_urlsafe(32)


def hash_token(raw_token: str) -> str:
    """Return the SHA-256 hex digest of a raw session or CSRF token."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def derive_csrf_token(raw_session_token: str) -> str:
    """Derive a stable session-bound CSRF token via HMAC-SHA256 keyed by the raw session token."""
    return hmac.new(
        raw_session_token.encode("utf-8"),
        CSRF_TOKEN_CONTEXT,
        hashlib.sha256,
    ).hexdigest()


def compute_rate_limit_key(normalized_email: str, pepper: str) -> str:
    """Compute HMAC-SHA256 key for PostgreSQL login rate limiting without storing PII."""
    return hmac.new(
        pepper.encode("utf-8"),
        normalized_email.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def constant_time_equals(left: str, right: str) -> bool:
    """Compare two ASCII/UTF-8 strings in constant time."""
    return hmac.compare_digest(left.encode("utf-8"), right.encode("utf-8"))
