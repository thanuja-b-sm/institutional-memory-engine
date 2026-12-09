# AI document summaries and findings

## Overview

When a user uploads a supported document or saves a note, the application stores its original and extracts searchable passages as usual. It then uses the server-configured Gemini or OpenRouter model to create a concise summary and draft findings. The drafts appear on the document page and stay separate from saved workspace findings until a workspace member approves them.

Document analysis does not use the workspace approval switches for Ask Memory or decision comparison. Selected document text excerpts are sent to the configured external provider automatically. The upload and document pages disclose this behavior.

## Processing flow

1. The existing intake pipeline validates the file, stores the original, creates an extraction revision, and saves typed passages.
2. A new source starts a versioned analysis run. Exact-byte duplicates return the existing source and do not start another run.
3. The analysis service selects up to twenty active passages, sampled across the document, and sends up to 30,000 characters total. Each passage excerpt is capped at 1,500 characters and receives a request-local citation label.
4. The model returns JSON containing a summary and up to twelve findings. A finding includes a title, statement, evidence classification, and one or more citations.
5. The backend maps citation labels to stored passage IDs and checks each quoted string against the exact excerpt sent to the model. Matching normalizes whitespace and equivalent Unicode punctuation, then stores the exact source text. A finding with an unverified citation is omitted; other verified findings remain available in a partial run.
6. The run, provider, model, prompt version, summary, findings, timestamps, and status are persisted. The original document remains available if AI analysis fails.
7. A member can edit, dismiss, or restore each draft. Approving a draft creates a reviewed `MemoryInsight` plus supporting `InsightEvidence` links. The saved finding then appears in Overview and uses the existing source citation, archive, and review behavior.

Ask Memory, decision comparison, and document analysis share a limit of five requests per workspace per minute. Analysis runs execute synchronously as part of intake. Each provider attempt has a 25-second timeout and OpenRouter can retry transient failures once. The document page checks in-progress runs and offers retry for failed, partial, and expired runs.

## Storage

The Alembic migration `b17d9c3a90e1` creates `document_analyses`; migration `c281d340f9a1` adds the `partial` state. Each row represents one run for a source and workspace. It stores the state (`running`, `completed`, `partial`, or `failed`), provider/model, prompt version, generated summary, and finding draft data in JSONB. Each finding carries its own review state (`pending`, `rejected`, or `approved`), citations, and review metadata.

Approved findings are also written to the existing `memory_insights` and `insight_evidence` tables. Their citations point to active source passages and remain subject to the current workspace and source ownership constraints.

## Provider configuration and privacy

The service uses the existing server settings:

- `LLM_PROVIDER`: `google` or `openrouter`
- `GEMINI_API_KEY` and `GEMINI_MODEL` for direct Google Gemini
- `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` for OpenRouter
- Optional `OPENROUTER_FALLBACK_MODELS`, a comma-separated ordered list of backup OpenRouter model IDs. Choose models compatible with structured JSON output and review their current pricing before enabling them.

Both adapters request a JSON schema with the response shape. The backend applies field and collection constraints after receiving the answer, then verifies each cited quote against its labeled excerpt. For OpenRouter, choose a model that supports strict JSON schema responses, such as `google/gemini-3.8-flash`. Keep API keys in the ignored server `.env` or deployment secret store.

## Trace a request

The backend writes rotating JSON Lines to `logs/request-trace.log` by default. Set `TRACE_LOG_FILE` to override the path. Each file rotates at 5 MiB with three backups. For multiple backend service instances, give each instance its own log path.

In the browser Network panel, select the request and copy the response's `X-Request-ID`. Filter the log for that ID to follow these stages.

| Workflow | What to look for |
| --- | --- |
| Search documents | `keyword_search_finished` records the number of workspace-scoped passage matches. Search runs in PostgreSQL. |
| Ask Memory | `ask_search_finished` records local matches by evidence type. A model call starts after workspace approval, excerpt selection, and explicit send. Look for `ask_preview_consumed` and `provider_started` on the send request. |
| Document analysis | `document_passages_prepared` records the number and size of excerpts sent. `provider_response` records the actual model and finish reason. `citation_rejected` identifies a missing label or quote mismatch. `document_analysis_stored` records the run ID and final state. |

The trace stores operational metadata, including provider response IDs when available. Keys, document text, questions, and raw provider response bodies stay out of this file. A failed document analysis can still return HTTP 200 with a stored `failed` status. Check that status and the run's error message when diagnosing a completed HTTP request.

## API

All endpoints require an `organizationId` query parameter and are scoped to the source workspace.

| Endpoint | Purpose | Access |
| --- | --- | --- |
| `GET /api/v1/sources/{sourceId}/analysis` | Read the latest analysis run or `null` | Workspace member |
| `POST /api/v1/sources/{sourceId}/analysis` | Start or retry analysis. Returns an existing in-progress run or HTTP 429 if the workspace limit is reached. | CSRF-protected write role |
| `PATCH /api/v1/sources/{sourceId}/analysis/{analysisId}/findings/{findingId}` | Edit, dismiss, or restore a draft | CSRF-protected write role |
| `POST /api/v1/sources/{sourceId}/analysis/{analysisId}/findings/{findingId}/approve` | Approve and save a cited finding; optional title/statement edits are accepted | CSRF-protected write role |

Archived documents cannot be retried or reviewed until restored. The API contract has full response shapes and authorization notes in [api-contract.md](api-contract.md#document-ai-analysis).

## Manual verification

1. Apply the migration with `python -m alembic -c backend/alembic.ini upgrade head`.
2. Confirm the backend has the existing Gemini or OpenRouter server configuration, restart it, and open the frontend.
3. Upload a synthetic PDF or TXT with several clear facts and recommendations. Wait for intake to finish, then open the source.
4. Check the displayed provider/model, summary, draft findings, and passage citations. Open a citation and verify it leads to the matching passage.
5. Edit a draft and save it, dismiss and restore a different draft, and approve one. Refresh the source page and confirm the review states persist. Open the approved finding in Overview.
6. In a development environment, simulate an unavailable provider and upload another synthetic document. Confirm the source remains stored and searchable, the analysis shows a failure, and retry is available after provider configuration is restored.

See [the implementation plan](plans/04-ai-document-findings.md), [team setup](TEAM_SETUP.md#optional-gemini-comparison-and-ask-memory), and [architecture](architecture.md#sources-and-citations) for related design and setup details.
