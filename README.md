# Institutional Memory Engine

A workspace for uploading team documents, searching their passages, and saving findings with source citations.

## Run locally

Use Python 3.13, Node 24, and PostgreSQL 17. The [team setup guide](docs/TEAM_SETUP.md) covers dependency installation, database migration, and provisioning the first workspace and owner. Sign in at `http://127.0.0.1:5173`.

## Use the workspace

1. In **Documents**, choose **Add evidence** to upload PDF, TXT, CSV, or TSV files, or write or paste a note. Open a source to search it or download its original.
2. In **Search**, select documents and enter a question or keywords. Open a match to inspect the passage and its source.
3. Select **Save as finding**, write a summary, and choose the supporting passages. Open the finding from **Overview** to review, edit, or archive it.

See the [user guide](docs/USER_GUIDE.md), [architecture](docs/architecture.md), and [API contract](docs/api-contract.md). Planned work is tracked in the [roadmap](docs/ROADMAP.md) against the [product requirements](docs/requirements.md).

## Repository

| Path | Purpose |
| --- | --- |
| `backend/app` | FastAPI routes, application services, and PostgreSQL models |
| `backend/alembic` | Database migrations |
| `backend/tests` | Unit and integration tests with test-only fixtures |
| `frontend` | React pages and the API client |
| `docs` | Setup and product documentation |

Work from `develop` and use reviewed pull requests. Run backend tests against a dedicated test database, then run the frontend typecheck, tests, and build. Keep credentials, database dumps, and workspace files out of Git.

See the [UI and UX rulebook](docs/UI_UX_RULEBOOK.md) for the project’s interface patterns.
