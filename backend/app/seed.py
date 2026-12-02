"""Database bootstrap entrypoint importing the real Space Shuttle Safety Case Study."""

import sys

from app.core.database import get_session_factory
from scripts.import_case_study import CaseStudyImportSummary, import_case_study


def seed_case_study(verify_raw: bool = True) -> CaseStudyImportSummary:
    """Idempotently load the real historical case-study dataset into PostgreSQL."""
    session_factory = get_session_factory()
    with session_factory() as session:
        return import_case_study(session, verify_raw=verify_raw)


if __name__ == "__main__":
    verify_flag = "--skip-raw-verify" not in sys.argv[1:]
    result = seed_case_study(verify_raw=verify_flag)
    print(f"Bootstrapped real dataset: {result}")
