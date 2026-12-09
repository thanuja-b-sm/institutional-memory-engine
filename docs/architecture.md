# Architecture

The app runs as a React client, a FastAPI service, and PostgreSQL. Vite proxies `/api` to FastAPI in local development.

```text
React pages → typed API client → FastAPI routes → application services
                                                     ├─ PostgreSQL
                                                     └─ private directory or S3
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

`sources` is the logical document. `evidence_artifacts` references its immutable original and records workspace, checksum, exact byte count, MIME type, and basename. Original bytes live in a private directory or private S3 bucket behind the same streaming interface. The source and artifact join uses the workspace and source IDs. A unique workspace/checksum pair deduplicates exact bytes.

Intake hashes a bounded temporary file before parsing. After successful extraction, it takes a PostgreSQL transaction advisory lock for the object key, checks again for a duplicate, and publishes or verifies the private object. One database transaction makes the source, original reference, extraction revision, and passages visible. Retry reuses a verified orphan from a failed transaction. Maintenance takes the same lock and checks database references before deleting an orphan. Legacy originals are migrated by a resumable command and remain downloadable through a fallback during rollout.

After a new source and its passages commit, document analysis sends a bounded, evenly sampled set of active passage excerpts to the configured Gemini or OpenRouter model. The result is stored as a versioned analysis run with a summary, draft findings, processing status, provider/model, and review metadata. The original upload remains successful if the AI provider is unavailable. Each proposed citation is checked against the exact excerpt sent to the model. Workspace members can edit, dismiss, or approve drafts on the source page; approval creates a normal `MemoryInsight` and `InsightEvidence` record so saved findings appear in Overview and use existing citation, archive, and review paths. Document analysis follows server provider configuration and does not use the Ask Memory or decision-comparison workspace approval switches.

`extraction_revisions` records pipeline version and delimiter. `source_chunks` stores immutable passage IDs, order, text, and typed page, line, or record locators. The revision foreign key enforces source identity. A single active revision contributes new results. Existing findings can still resolve passages from earlier revisions and archived sources.

## Evidence search

PostgreSQL full-text search ranks passages for selected documents in the authorized workspace, using a generated search vector and GIN index. It returns up to three passages per source and twelve overall. The document library reads paginated source summaries. Source detail uses metadata, with original and search actions.

Decision matching can combine full-text ranking and exact pgvector cosine ranking. The CPU worker indexes token windows as derived data keyed to the original passage and artifact version. Query eligibility is checked against the workspace, source selection, and active extraction revision. A missing index or model falls back to keyword results.

## Decisions and incidents

Decisions have a workspace-owned identity and a pointer to their active version. An open review holds proposed fields and evidence and is bound to the current version. The decision row serializes edits and outcomes. Revision tokens reject stale writes. Approvals write the outcome, version, and pointer in one transaction. Reaffirming or deferring writes an outcome against the existing version.

Incident, review, and version citations use the same source and passage ownership checks as findings. The record matcher ranks explicit review links and exact asset or lot identifiers ahead of full-text hits.

## External comparison

An organization-level approval gates Gemini. A preview binds the editor, review, active version, selected passage IDs, provider configuration and content digest. Approval expires after ten minutes. The app rechecks those constraints and consumes the request before the network call. Gemini receives the approved decision context and selected excerpts, with request-local citation labels.

Generation runs independently of review outcomes. The response validator resolves labels to the supplied passage IDs and checks quotes against the outgoing excerpt. The app stores preview metadata for expiry and rate limits. Prompts and model answers are handled in memory.


## Decision lifecycle

Approved snapshots remain immutable. A review outcome changes applicability and closes the review in one transaction. The decision row serializes review writes and archive operations. An archive event records the actor and time in the transaction that changes visibility. The current pointer remains available for history after expiry or revocation. Due state is calculated from UTC calendar dates when the record is read.

## Ask Memory

PostgreSQL supplies passage, decision version, and incident evidence under the current workspace scope. Document search shares the existing keyword and optional semantic pipeline. The result keeps the three ranked groups and their stable citation locations.

Ask Memory and decision comparisons share the Google SDK and workspace request ceiling. Their workspace consents are independent. An Ask Memory approval stores actor and workspace IDs, reference keys, configuration, a digest, and expiration. The server reconstructs and verifies the outgoing payload, consumes the approval in a transaction, releases locks during inference, then rechecks eligibility. Generated claims and their exact quotes are validated against the selected excerpts before being returned.
