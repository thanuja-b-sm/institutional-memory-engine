# Architecture

The app runs as a React client, a FastAPI service, and PostgreSQL. Vite proxies `/api` to FastAPI in local development.

```text
React pages → typed API client → FastAPI routes → application services → PostgreSQL
```

| Component | Responsibility |
| --- | --- |
| `frontend/src/pages` | Workspace overview, documents, search, and account screens |
| `frontend/src/services/api` | HTTP contracts, session requests, and CSRF headers |
| `backend/app/api/v1` | Request validation, authorization dependencies, and response contracts |
| `backend/app/services` | Workspace access, document intake, evidence search, and findings |
| `backend/app/models`, `backend/alembic` | Persistence and schema migrations |

## Access

Workspaces use an organization ID and a membership with an owner, admin, member, or viewer role. The server checks membership on each business request. Accounts use Argon2id password hashes and server-managed sessions. The browser receives an HttpOnly session cookie. Mutations and evidence search require a trusted Origin and session-bound CSRF token.

## Sources and citations

`sources` holds metadata and SHA-256 checksums. `source_originals` holds original uploaded bytes. `source_chunks` holds extracted passages and available page or section locators. Intake extracts text synchronously and commits the source, original, and passages in one transaction. Identical bytes in the same workspace resolve to one source.

The workspace response loads finding and document summaries. Document details load passages on demand. The original has a separate authorized download endpoint. A finding retains its source and chunk links when the source is archived.

## Evidence search

PostgreSQL full-text search runs over selected documents in the requested workspace. It searches completed, active sources and considers uploaded text and existing verified excerpts. The service returns up to three passages per document and twelve total. Search and findings share the same passage view. Tests build their own records in the test database.
