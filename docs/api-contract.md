# API Contract

- **Base URL (Local Development):** `http://127.0.0.1:8000/api/v1` (relative `/api/v1` from the frontend)
- **Interactive Swagger UI:** `http://127.0.0.1:8000/docs` (disabled alongside `/redoc` and `/openapi.json` when `APP_ENV=production`)
- **Frontend Proxy Path:** Vite dev server (`http://127.0.0.1:5173`) proxies `/api` requests to `http://127.0.0.1:8000`.
- JSON response fields use camelCase except for the existing health endpoint. Unless specified otherwise, use `organizationId` to select a workspace. With multiple memberships, supply the workspace ID explicitly.
- Source and session timestamps use ISO-8601.

---

## Implemented Endpoints

### `GET /api/v1/health`

Verifies FastAPI application liveness without requiring a PostgreSQL connection.

**Response (`200 OK`):**

```json
{
  "status": "ok",
  "service": "Institutional Memory Engine API",
  "version": "0.1.0",
  "environment": "development",
  "api_prefix": "/api/v1"
}
```

### `GET /api/v1/health/ready`

Verifies live PostgreSQL database connectivity (`SELECT 1`) without exposing credentials.

**Response (`200 OK`):**

```json
{
  "status": "ready",
  "database": "connected",
  "detail": null
}
```

**Response (`503 Service Unavailable`):**

```json
{
  "status": "not_ready",
  "database": "unavailable",
  "detail": "PostgreSQL connection failed (OperationalError)."
}
```

### `GET /`

Returns basic service metadata and endpoint pointers.

---

## Implemented Business Endpoints (`/api/v1`, camelCase JSON)

### `GET /api/v1/organization`
- **Query:** `organizationId?: string` (alias: `organization_id`, may be omitted with one membership)
- **Response (`200 OK`):** `Organization` (`{ id, name, subtitle, disclaimer?, isEmpty?, region }`), `403` if unauthorized.

### `POST /api/v1/organization`

An account that owns or administers a workspace can create a new empty workspace with `{ name }`. Returns `201` with the new organization and grants the creator owner access.

### Workspace administration

These routes require owner or admin membership in the target workspace. Mutations also require the trusted Origin and CSRF token.

| Method and path | Input | Result |
| --- | --- | --- |
| `PATCH /api/v1/organization/{workspaceId}` | `{ name }` | Updated workspace. |
| `GET /api/v1/organization/{workspaceId}/members` | — | `{ members }`, with membership ID, name, email, and role. |
| `POST /api/v1/organization/{workspaceId}/members` | `{ email, role }` | `201` for a new membership or `200` for a same-role retry. |
| `PATCH /api/v1/organization/{workspaceId}/members/{membershipId}` | `{ role }` | Updated membership. |
| `DELETE /api/v1/organization/{workspaceId}/members/{membershipId}` | — | `204` after removal. |

Managed roles are `viewer` and `member`. Assignment uses an exact match against a normalized email for an active account. An unavailable account or membership returns `404`. Assignment with a different existing role returns `409`. Owner and admin memberships are protected. Access checks use current memberships on subsequent requests, including requests from already signed-in accounts.

### `GET /api/v1/workspace`

Returns the authorized workspace, accessible workspaces, findings with evidence references, and document summaries. Use source detail to request a document’s passages. Accepts `organizationId`.

### `GET /api/v1/sources`
- **Query:** `organizationId?: string` (alias: `organization_id`), `status?: SourceStatus`, `department?: string`, `fileType?: string` (alias: `file_type`)
- **Response (`200 OK`):** `Source[]` (`uploadedAt` serialized as UTC ISO-8601). Use the source detail endpoint for passages from user uploads.

### `GET /api/v1/sources/library`

Accepts `organizationId`, `q` for a literal title or filename substring, `archived` (default false), and an opaque `cursor`. Returns `{ sources, nextCursor, policy }`, ordered by upload time and stable ID. Each page has up to 30 summaries. Reuse a cursor with the same filters. Policy contains `fileBytes` keyed by lowercase extension, `pdfPages`, `noteBytes`, and `queueFiles`.

### `POST /api/v1/sources/upload`

Send one multipart `file`. Pass the selected workspace as `organizationId` in the query. Older clients can pass it in the form. An unambiguous single membership can omit it. Optional fields are `department` and `delimiter` (comma or semicolon for CSV). TSV always uses tabs. The defaults are 50 MB and 1,000 pages for text-based PDF, 10 MB for UTF-8 TXT, and 20 MB for UTF-8 CSV/TSV. `MAX_UPLOAD_SIZE_MB` can lower a file limit. Units are decimal.

### `POST /api/v1/sources/note`

Send JSON `{ title, text }` with `organizationId` in the query or body when needed. Title is required and up to 255 characters. The note's UTF-8 body is limited to 256 KB and saved as TXT.

Both intake routes require a session, trusted Origin, CSRF, and an owner, admin, or member role. The result is a source summary with `intakeOutcome`. A new source returns `201 created` after publish, indexing, and an automatic AI analysis attempt. The source remains available if analysis fails; inspect the document analysis endpoint for its status and retry action. An exact-byte retry returns `200 duplicate`, with the existing ID, original metadata, and archive state. Intake errors return `{ detail, code }` for resource, format, content, and storage failures. Typical codes have HTTP statuses `413`, `415`, `422`, and `503`. Rejected items leave no visible source. The configured external AI provider receives selected text excerpts from newly uploaded documents without a separate workspace approval step.

### `GET /api/v1/sources/{source_id}`

Accepts `organizationId` and `includePassages` (default true). Returns metadata and, when requested, the active revision's passages in order. A typed locator is `{ kind, start, end }` with kinds `page`, `line`, and `record`. Positions are one-based. Older rows may lack a locator. Curated PDFs can retain a printed `pageNumber` and a separate file `pdfPage`. Existing verified excerpts retain `verbatim`.

### `GET /api/v1/sources/{source_id}/passages/{chunk_id}`

Requires `organizationId` and a current workspace membership. Returns `{ source, passage, previous, following, superseded }`. Neighbors are nullable and belong to the same extraction revision as the cited passage. Each passage includes its `organizationId`, `sourceId`, `revisionId`, `sourceChunkId`, `excerpt`, and nullable `locator`. The source summary includes `hasOriginal` and `archivedAt`. Archived documents and superseded passages remain readable through this endpoint. A missing or mismatched source and passage returns `404`, and an unauthorized workspace returns `403`. Citation responses are private and non-cacheable.

### Document AI analysis

- `GET /api/v1/sources/{source_id}/analysis?organizationId=...` returns the latest stored run or `null`.
- `POST /api/v1/sources/{source_id}/analysis?organizationId=...` retries analysis for a source. It requires CSRF and a write role. An in-progress run is reused.
- `PATCH /api/v1/sources/{source_id}/analysis/{analysis_id}/findings/{finding_id}?organizationId=...` edits a draft or marks it dismissed/restored.
- `POST /api/v1/sources/{source_id}/analysis/{analysis_id}/findings/{finding_id}/approve?organizationId=...` saves the reviewed draft as a normal cited workspace finding. Optional `title` and `statement` fields allow edits during approval.

Analysis responses include run status, model and prompt versions, summary, and findings with source passage IDs and exact quotes. Each citation must match text sent to the provider. Analysis attempts share the existing workspace limit of five provider requests per minute. Finding approval and draft review require a session, trusted Origin, CSRF token, and owner/admin/member role. Review of archived documents is disabled until restored.

### `GET /api/v1/sources/{source_id}/original`

Streams authorized original bytes as a private attachment with the stored filename. Accepts `organizationId`. Curated sources can carry an external link.

### `PATCH /api/v1/sources/{source_id}` and `DELETE /api/v1/sources/{source_id}`

Workspace owners, admins, and members may update the title or department with `PATCH`. Set `archived: false` to restore a document. `DELETE` archives it and returns the updated source. Archived sources leave the default listing and search results. Workspace members can still access the original and its cited passages.

### `GET /api/v1/insights`
- **Query:** `organizationId?: string` (alias: `organization_id`), `status?: InsightStatus`
- **Response (`200 OK`):** `MemoryInsight[]` including nullable `confidence` (`number | null`) and `evidence` (`{ sourceId, evidenceRole, pageNumber?, excerpt? }[]`) provenance records.

### Finding management

- `POST /api/v1/insights` creates a finding with `{ title, summary, chunkIds? }`.
- `GET /api/v1/insights/{insight_id}` opens a finding, including archived findings.
- `PUT /api/v1/insights/{insight_id}` updates its text and optionally replaces the cited passages. Editing a reviewed finding reopens it.
- `DELETE /api/v1/insights/{insight_id}` archives a finding. `POST /api/v1/insights/{insight_id}/restore` restores it. Both return the updated finding.

Finding mutations require the session, Origin, CSRF token, and a write role in the requested workspace. New citations require searchable passages from an active extraction in an unarchived document. Existing citations can be retained when editing a finding. Document and finding responses expose nullable `archivedAt`. The workspace response includes archived summaries for restoration.

### `PATCH /api/v1/insights/{insight_id}`
- **Path:** `insight_id`
- **Query:** `organizationId?: string` (alias: `organization_id`)
- **Headers:** `Origin`, `X-CSRF-Token` (plus HttpOnly `ime_session` cookie)
- **Authorization:** Requires `owner`, `admin`, or `member` role (`viewer` receives `403 Forbidden`). `reviewedBy` is attributed server-side to the authenticated user's `fullName`.
- **Request:** `{ status: "open" | "monitoring" | "reviewed", reviewedBy?: string }`
- **Response (`200 OK`):** Updated `MemoryInsight` persisted in PostgreSQL (`404` if unknown in authorized org, `422` if invalid status).

---

## Authentication & Session Endpoints (`/api/v1/auth`)

All `/api/v1/auth/*` responses set `Cache-Control: no-store`. Server sessions are opaque tokens stored hashed (`SHA-256`) in `user_sessions` and delivered only via the host-only `ime_session` cookie (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure=True` in production). CSRF tokens are deterministically derived from the session token via HMAC-SHA256 and kept only in React memory (`X-CSRF-Token` header on state-changing requests alongside exact `Origin` validation).

- `POST /api/v1/auth/login` — Validates `Origin`, normalizes email, enforces PostgreSQL HMAC rate limiting (5 failures per 15-minute window using `LOGIN_RATE_LIMIT_PEPPER`), verifies Argon2id password, sets `ime_session` cookie, returns `{ user, csrfToken }`.
- `GET /api/v1/auth/me` — Requires valid `ime_session` cookie; validates session without rotating `csrfToken` (multi-tab safe), returns `{ user, csrfToken }`.
- `POST /api/v1/auth/logout` — Requires `Origin` + `X-CSRF-Token`; revokes current session and clears `ime_session` cookie.
- `GET /api/v1/auth/sessions` — Requires valid session; lists active sessions for the current user (`{ sessions: [...] }` with `isCurrent`, `userAgent`, `lastSeenAt`).
- `DELETE /api/v1/auth/sessions/{session_id}` — Requires `Origin` + `X-CSRF-Token`; revokes a session owned by the current user (`404` otherwise).
- `POST /api/v1/auth/logout-all` — Requires `Origin` + `X-CSRF-Token`; revokes all active sessions owned by the current user.

---

## Evidence search

### `POST /api/v1/memory/search`

- Body uses `{ organizationId?, question, sourceIds }`. Supply 3–500 characters and 1–8 document IDs.
- The endpoint checks the session, trusted Origin, CSRF token, and workspace membership. Viewers can search.
- The response is `{ passages }` with up to three matches per document and twelve overall. Each match includes its source ID, chunk ID, excerpt, and available page or section locators. A search with zero matches returns `{ "passages": [] }`.
- An unavailable document ID returns `404`. An unauthorized workspace returns `403`. Archived documents are excluded from matches.

## Workspace decisions and incidents

All routes below are under `/api/v1/workspaces/{organizationId}`. Reads require workspace membership. Writes require an editor role plus the usual Origin and CSRF headers. Matching also requires Origin and CSRF.

- `GET /decisions` and `GET /incidents` return up to 25 records and accept `offset`. Append a record ID for its detail. Decision detail includes the latest approved version number, lifecycle status, archive history, open review, approved versions, and completed outcomes. `GET /decisions` also accepts `status`, `review=open|due`, `missingEvidence`, `archived`, `owner`, `department`, `asset`, `lot`, `effectiveFrom`, and `effectiveTo`. Date filters are inclusive. `archived=true` lists archived decisions.
- `POST /incidents` accepts `title`, `description`, an offset-aware `occurredAt`, typed `identifiers`, and optional `passageIds`. Identifiers have a `kind` of `asset` or `lot` and a `value`.
- `POST /decisions` accepts `title` and an optional `incidentId` and creates an initial draft. `POST /decisions/{id}/reviews` opens a review of an approved decision and accepts an optional `incidentId`.
- `PUT /decisions/{id}/reviews/{reviewId}` saves `revision`, `fields`, and `passageIds`. The fields are `title`, `rationale`, `assumptions`, `scope`, `authority`, `effectiveDate` (calendar date), `reviewCondition`, and `identifiers`. Include the returned revision on each write. `POST` to the same review's `/outcome` with those fields plus `outcome` and `reason` to close it. Use `approve` for the initial draft and `revise`, `reaffirm`, `defer`, `expire`, or `revoke` for a review. Draft fields also accept optional `alternatives`, `owner`, `department`, `contributors`, `exclusions`, `expectedOutcome`, `observedOutcome`, `reviewDate`, and `expiryDate`. Stale writes and competing outcomes return `409`.
- `PATCH /decisions/{id}/archive` accepts `{ "archived": true|false }`. Drafts and terminal decisions can be archived and restored. Repeating the current archive state does not add an audit event.
- `POST /memory/matches` accepts an optional question, asset or lot identifiers, and decision or incident context. An optional `sourceIds` list restricts evidence to up to eight documents. The result contains related decisions and incidents with match reasons, plus linked and matching passages. Existing historical citations remain available through the passage detail endpoint.

### Gemini review assistance

- `GET /review-provider` returns `provider` (`google` or `openrouter`), `configured`, `enabled`, and `approvedAt`. Workspace owners and admins use `PUT /review-provider` with `enabled` and `termsConfirmed`. Enabling requires `termsConfirmed: true`. Workspaces start disabled.
- An editor with an open review of an approved decision can `POST /decisions/{id}/reviews/{reviewId}/assistance/preview` with one to eight current `passageIds`. The response contains the outgoing context, excerpts, model, request ID, and expiration. It includes workspace evidence references for preview display.
- `POST /decisions/{id}/reviews/{reviewId}/assistance/generate` accepts the preview's `requestId`. The app consumes that ID before dispatch and validates the approved workspace, reviewer, active version, selected evidence, and payload. Results include a status, verified findings and citations, and evidence gaps. `409` indicates a preview that needs to be rebuilt, `429` a request limit or provider quota, `502` invalid provider output, `503` provider unavailability, and `504` a timeout.


### Ask Memory

These endpoints sit under `/api/v1/workspaces/{organizationId}/memory/ask`. POST and PUT require the session CSRF token and trusted origin.

- `POST /search` accepts `{ question, kinds?, sourceIds? }`. The question limit is 500 characters. The default kinds are `documents`, `decisions`, and `incidents`. An explicit `sourceIds` list limits documents to up to eight IDs. The result provides ranked excerpts for each kind and the document retrieval status.
- `GET /provider` returns the provider status. Owners and admins can `PUT /provider` with `{ enabled, termsConfirmed }`. This approval covers Ask Memory only.
- `POST /preview` accepts `{ question, evidence }` with one to eight distinct evidence keys. A key uses `kind: "passage"` with `passageId`, `kind: "decision"` with `versionId` and `field`, or `kind: "incident"` with `incidentId` and `field`. The editor receives the outgoing question, labeled excerpts, model, request ID, and expiry.
- `POST /generate` accepts `{ requestId, question }`. It returns an answer with claim-level citations and gaps, or an insufficient-evidence result. A preview is single-use and expires in ten minutes. Changed or expired approvals return `409`. Provider output and availability errors use the same status codes as the comparison endpoint.
