# Institutional Memory Engine

A prototype for reviewing past decisions and the documents behind them. The sample workspace follows recommendations about Space Shuttle safety oversight from the Rogers Commission through NASA's implementation records and the Columbia Accident Investigation Board's later findings. The case is an independent reconstruction from public records.

## What works

- Start from a case question, open its supporting evidence, and mark findings as reviewed. Use **Timeline**, **Documents**, and **Connections** to explore the case.
- Open source records with publishers, links, retrieval metadata, and page or section locators. The seed verifies selected strings against the original records and matches the full text of the three passages cited in the lead finding. Unverified wording is shown as a summary.
- Upload a text-based PDF, UTF-8 TXT, or UTF-8 CSV in **Documents** as an owner, admin, or member. The app extracts text locally, stores the original and its passages, and displays them in the workspace. Re-uploading the same bytes in the same workspace returns the existing record. Viewers can read documents and download originals.
- Use local accounts with organization-scoped authorization and persistent review status.

Uploading makes passages available to **Compare**. Choose documents and select **Find passages** to search locally. A server configured with `GEMINI_API_KEY` can run a draft comparison after you review the passages. Drafts remain separate from reviewed findings. See the [prototype work plan](docs/PROTOTYPE_PLAN.md).

## Run locally

The app uses Python 3.13, Node 24, and PostgreSQL 17. Follow the [team setup guide](docs/TEAM_SETUP.md) for databases, environment variables, migrations, the sample dataset, and your first account. Use `npm ci` in `frontend/` for the locked frontend dependencies.

After pulling an update with migrations, run the following from the repository root with the backend environment activated.

```sh
alembic -c backend/alembic.ini upgrade head
```

To refresh the curated case in an existing development database, run `PYTHONPATH=backend backend/.venv/bin/python -m app.seed` from the repository root. The import updates the case while retaining review status and user uploads.

Once signed in, open **Documents**, choose a document, and check that its passages and **Download original** link appear. The server defaults to a 25 MB file limit. PDFs must contain selectable text, with a maximum of 200 pages. For validation and response details, see the [API contract](docs/api-contract.md).

## Repository

| Path | Purpose |
| --- | --- |
| `backend/app` | FastAPI endpoints, authorization, PostgreSQL models, and source extraction |
| `backend/alembic` | Database migrations |
| `backend/scripts` | Fetch, verify, and import the sample case |
| `backend/tests` | Backend tests, including tests that require a dedicated PostgreSQL test database |
| `frontend` | React UI and API client |
| `data/source_registry` | Tracked manifests and curated case data |
| `docs` | [Architecture](docs/architecture.md), [API](docs/api-contract.md), [setup](docs/TEAM_SETUP.md), and [work plan](docs/PROTOTYPE_PLAN.md) |

Develop from `develop` and use reviewed changes to integrate work. Run backend tests against a dedicated test database, check Alembic, and run the frontend typecheck, tests, and build. Keep secrets, database dumps, downloaded caches, and user documents out of Git.
