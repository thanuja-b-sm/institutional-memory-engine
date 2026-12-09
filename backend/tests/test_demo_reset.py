"""Keep the database-wide reset scoped to disposable local installations."""

import pytest

from app.core.config import Settings
from app.demo_reset import require_demo_target


@pytest.mark.parametrize(
    ("environment", "storage", "target", "confirmation", "allowed"),
    [
        ("development", "local", "127.0.0.1/practice_demo", "practice_demo", True),
        ("development", "local", "127.0.0.1/practice_demo", "other_demo", False),
        ("development", "local", "127.0.0.1/institutional_memory", "institutional_memory", False),
        ("development", "local", "127.0.0.1/practice_test", "practice_test", False),
        ("development", "local", "database.example/practice_demo", "practice_demo", False),
        ("staging", "local", "127.0.0.1/practice_demo", "practice_demo", False),
        ("development", "s3", "127.0.0.1/practice_demo", "practice_demo", False),
    ],
)
def test_reset_accepts_only_named_local_demo(environment, storage, target, confirmation, allowed):
    url = f"postgresql+psycopg://{target}"
    settings = Settings(
        _env_file=None, app_env=environment, evidence_storage=storage,
        evidence_s3_bucket="test-fixtures", database_url=url,
    )

    if allowed:
        assert require_demo_target(settings, confirmation) == url
    else:
        with pytest.raises(ValueError):
            require_demo_target(settings, confirmation)
