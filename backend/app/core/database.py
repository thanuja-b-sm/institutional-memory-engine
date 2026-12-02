"""Synchronous SQLAlchemy engine, session factory, and FastAPI DB dependency."""

from collections.abc import Generator
from functools import lru_cache
import logging

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings

logger = logging.getLogger(__name__)


class DatabaseConfigurationError(RuntimeError):
    """Raised when DATABASE_URL is missing or invalid."""


def resolve_database_url(explicit_url: str | None = None) -> str:
    """Resolve database URL from an explicit override or Pydantic Settings."""
    if explicit_url:
        return explicit_url
    settings = get_settings()
    if settings.database_url is None:
        raise DatabaseConfigurationError(
            "DATABASE_URL is not configured. Set it in the root .env file."
        )
    return settings.database_url.get_secret_value()


@lru_cache(maxsize=4)
def get_engine_for_url(database_url: str) -> Engine:
    """Create and cache a synchronous SQLAlchemy Engine for the given PostgreSQL URL."""
    return create_engine(
        database_url,
        pool_pre_ping=True,
        future=True,
    )


def get_engine() -> Engine:
    """Return the synchronous SQLAlchemy Engine for the configured DATABASE_URL."""
    return get_engine_for_url(resolve_database_url())


def get_session_factory(database_url: str | None = None) -> sessionmaker[Session]:
    """Return a synchronous SQLAlchemy sessionmaker."""
    url = resolve_database_url(database_url)
    engine = get_engine_for_url(url)
    return sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a synchronous database session."""
    session_factory = get_session_factory()
    db = session_factory()
    try:
        yield db
    finally:
        db.close()


def check_database_connection(database_url: str | None = None) -> tuple[bool, str | None]:
    """Verify PostgreSQL connectivity without exposing credentials in errors or logs."""
    try:
        url = resolve_database_url(database_url)
        engine = get_engine_for_url(url)
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True, None
    except DatabaseConfigurationError as exc:
        logger.warning("Database readiness check failed: %s", exc)
        return False, str(exc)
    except SQLAlchemyError as exc:
        error_type = type(exc).__name__
        logger.warning("PostgreSQL readiness check failed (%s).", error_type)
        return False, f"PostgreSQL connection failed ({error_type})."
