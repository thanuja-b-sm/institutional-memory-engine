# Institutional Memory Engine

A workspace for preserving the evidence behind team decisions, reviewing those decisions as circumstances change, and finding cited evidence.

## Run locally

Use Python 3.13, Node 24, and PostgreSQL 17. The [team setup guide](docs/TEAM_SETUP.md) covers dependency installation, database migration, and provisioning the first workspace and owner. Sign in at `http://127.0.0.1:5173`.

For a fresh team walkthrough, load the [Weligama Learning Centre Network exercise](docs/DEMO_EXERCISE.md). It includes local role accounts, a case with cited evidence, and follow-up material for a second round.

## Use the workspace

1. In **Documents**, choose **Add evidence** to upload PDF, TXT, CSV, or TSV files, or write or paste a note. The configured external AI provider automatically summarizes new sources and drafts cited findings. Review, edit, dismiss, or approve those findings from the document page. Open a source to search it or download its original.
2. In **Search**, select documents and enter a question or keywords. Open a match to inspect the passage and its source.
3. In **Decisions**, draft a decision or log an incident. Attach evidence, record a human review outcome, and reopen the approved rationale and versions from the timeline.
4. In **Ask Memory**, select evidence types and ask a question. Open document passages, approved versions, or incidents from the local results. Editors in an approved workspace can preview selected excerpts and send them to Gemini.
5. Select **Save as finding** to write a summary with supporting document passages. Open the finding from **Overview** to review, edit, or archive it.

See the [user guide](docs/USER_GUIDE.md), [AI document findings feature guide](docs/AI_DOCUMENT_FINDINGS.md), [architecture](docs/architecture.md), and [API contract](docs/api-contract.md). Planned work is tracked in the [roadmap](docs/ROADMAP.md) against the [product requirements](docs/requirements.md).

## Repository

| Path | Purpose |
| --- | --- |
| `backend/app` | FastAPI routes, application services, and PostgreSQL models |
| `backend/alembic` | Database migrations |
| `backend/tests` | Unit and integration tests with test-only fixtures |
| `frontend` | React pages and the API client |
| `docs` | Setup and product documentation |

Branch from `feature/product-baseline` for the Decision Continuity release and target that branch in reviewed pull requests. Run backend tests against a dedicated test database, then run the frontend typecheck, tests, and build. Keep credentials, database dumps, and workspace files out of Git.

See the [UI and UX rulebook](docs/UI_UX_RULEBOOK.md) for the project’s interface patterns.
