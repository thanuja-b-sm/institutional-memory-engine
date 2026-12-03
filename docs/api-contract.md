# API Contract

- **Base URL (Local Development):** `http://127.0.0.1:8000/api/v1` (relative `/api/v1` from the frontend)
- **Interactive Swagger UI:** `http://127.0.0.1:8000/docs` (disabled alongside `/redoc` and `/openapi.json` when `APP_ENV=production`)
- **Frontend Proxy Path:** Vite dev server (`http://127.0.0.1:5173`) proxies `/api` requests to `http://127.0.0.1:8000`.
- **JSON & Query Parameter Convention:** All `/api/v1` Pydantic response models inherit `CamelModel` (`backend/app/schemas/base.py`), using `alias_generator=to_camel` and `populate_by_name=True` to match frontend TypeScript interfaces in `frontend/src/types/memory.ts`. *(Legacy `/api/v1/health` preserves `api_prefix` for backward compatibility.)* Query parameters standardize on camelCase names (for example `organizationId`, `fileType`, `eventType`, `startDate`, `endDate`), while backend endpoints also accept snake_case aliases (`organization_id`, `file_type`, `start_date`, `end_date`) for compatibility.
- **Timestamp Serialization:** Timestamp fields such as `Source.uploadedAt` and `OrganizationalEvent.timestamp` are serialized as UTC ISO-8601 strings (for example `2026-11-30T09:15:00Z`).
- **Unavailable feature:** `POST /api/v1/memory/ask` returns HTTP `501`.

---

## Implemented Endpoints

### `GET /api/v1/health`

Verifies FastAPI application liveness without requiring a PostgreSQL connection or Gemini API key.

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
- **Query:** `organizationId?: string` (alias: `organization_id`, defaults to the authenticated user's primary organization such as `org-space-shuttle-case-study`)
- **Response (`200 OK`):** `Organization` (`{ id, name, subtitle, disclaimer?, isEmpty?, region }`), `404` if missing.

### `POST /api/v1/organization`

An account that owns or administers a workspace can create a new empty workspace with `{ name }`. Returns `201` with the new organization and grants the creator owner access.

### `GET /api/v1/workspace`

Returns the authorized workspace, accessible workspaces, findings with evidence references, and document summaries. Source text, timeline, and graph data are read through their own endpoints. Accepts `organizationId`.

### `GET /api/v1/overview`
- **Query:** `organizationId?: string` (alias: `organization_id`, defaults to the authenticated user's primary organization)
- **Response (`200 OK`):** `OverviewData` (`{ organization, organizations, entities, relationships, sources, events, insights, conversations, notifications, stats, recentDecisions, recentEvents }`) where `stats` includes `totalEntities`, `totalRelationships`, `evidenceSupportedRelationships` (actual `evidence_status == "supported"` count), `totalSources`, `totalEvents`, `openInsights`.

### `GET /api/v1/graph`
- **Query:** `organizationId?: string` (alias: `organization_id`)
- **Response (`200 OK`):** `GraphData` (`{ entities: Entity[], relationships: Relationship[] }`)
  - `Relationship` preserves `sourceId`, `targetId`, `sourceEntityId`, `targetEntityId`, `verified`, `reviewStatus` (`proposed | verified | rejected`), `evidenceStatus` (`supported | missing | unavailable`), nullable `confidence` (`number | null`), `metadata`, and `evidenceRef` (only when available).

### `GET /api/v1/graph/{entity_id}`
- **Path:** `entity_id`
- **Query:** `organizationId?: string` (alias: `organization_id`)
- **Response (`200 OK`):** `EntityDetailData` (`{ entity, connectedEntities: [{ entity, relationship, direction }], relatedDecisions, supportingDocuments }`), `404` if unknown.

### `GET /api/v1/graph/{entity_id}/neighborhood`
- **Path:** `entity_id`
- **Query:** `organizationId?: string` (alias: `organization_id`)
- **Response (`200 OK`):** `GraphData` (`{ entities: Entity[], relationships: Relationship[] }`), 1-hop neighborhood preserving edge direction, `404` if unknown.

### `GET /api/v1/sources`
- **Query:** `organizationId?: string` (alias: `organization_id`), `status?: SourceStatus`, `department?: string`, `fileType?: string` (alias: `file_type`)
- **Response (`200 OK`):** `Source[]` (`uploadedAt` serialized as UTC ISO-8601). Use the source detail endpoint for passages from user uploads.

### `POST /api/v1/sources/upload`

- **Multipart fields:** `file` (required), `department` (optional), and `organizationId` (optional with one membership, otherwise required). `organizationId` may also be a query parameter.
- **Authorization:** Session, allowed Origin, CSRF token, and an owner, admin, or member role in the workspace.
- **Supported content:** PDF with selectable text, UTF-8 TXT, and UTF-8 CSV. Default file limit is 25 MB, set by `MAX_UPLOAD_SIZE_MB`. PDF input is limited to 200 pages. All uploads have a 500,000 extracted character limit.
- **Response (`201 Created`):** Source metadata with `hasOriginal: true`. The original and extracted text are committed before the response. A retry with identical bytes in the same workspace returns the same record and its original metadata.
- **Errors:** `413` oversized file, `415` unsupported format, `422` missing file or unreadable text. Rejected uploads produce no source record.

### `GET /api/v1/sources/{source_id}`

Returns one authorized source with its text chunks ordered by chunk index. For a curated PDF, `pageNumber` is the printed page and `pdfPage` is the one-based page used to open the PDF. Uploaded PDF page numbers are one-based file positions. A curated chunk has `verbatim: true` when the entire seeded excerpt is checked against its source. Accepts `organizationId`.

### `GET /api/v1/sources/{source_id}/original`

Returns the original uploaded bytes as an attachment. Accepts `organizationId`. Curated sources use their external source links.

### `PATCH /api/v1/sources/{source_id}` and `DELETE /api/v1/sources/{source_id}`

Workspace owners, admins, and members may update the title or department with `PATCH`. Set `archived: false` to restore a document. `DELETE` archives it and returns the updated source. Archived sources leave the default listing and search results. Workspace members can still access the original and its cited passages.

### `GET /api/v1/timeline`
- **Query:** `organizationId?: string` (alias: `organization_id`), `department?: string`, `eventType?: string` (alias: `category`), `search?: string` (alias: `q`), `startDate?: datetime` (alias: `start_date`), `endDate?: datetime` (alias: `end_date`)
- **Response (`200 OK`):** `OrganizationalEvent[]` ordered descending by `occurredAt` (`timestamp` in UTC ISO-8601).

### `GET /api/v1/insights`
- **Query:** `organizationId?: string` (alias: `organization_id`), `status?: InsightStatus`
- **Response (`200 OK`):** `MemoryInsight[]` including nullable `confidence` (`number | null`) and `evidence` (`{ sourceId, evidenceRole, pageNumber?, excerpt? }[]`) provenance records.

### Finding management

- `POST /api/v1/insights` creates a finding with `{ title, summary, chunkIds? }`.
- `GET /api/v1/insights/{insight_id}` opens a finding, including archived findings.
- `PUT /api/v1/insights/{insight_id}` updates its text and optionally replaces the cited passages. Editing a reviewed finding reopens it.
- `DELETE /api/v1/insights/{insight_id}` archives a finding. `POST /api/v1/insights/{insight_id}/restore` restores it. Both return the updated finding.

Finding mutations require the session, Origin, CSRF token, and a write role in the requested workspace. Document and finding responses expose nullable `archivedAt`. The workspace response includes archived summaries for restoration.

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

## Evidence search and comparison

### `POST /api/v1/memory/compare`

- **Request**. `{ question, organizationId?, sourceIds, mode? }`. Supply a question of 3–500 characters and 1–8 document IDs. The default mode is `find`.
- **Access**. The endpoint checks the session, Origin, CSRF, and organization membership. All supplied document IDs must belong to that workspace. Find mode works for viewers. Compare mode requires a role with write access.
- **Find mode**. Returns `outcome: "passages"`, a bounded list of matching source passages with citation details, and `canCompare`. It runs locally in PostgreSQL. A search with no matches returns an empty list.
- **Compare mode**. Requires a configured Gemini key. Uses one request with the question and the matching passages. Returns `comparison` or `insufficient_evidence`, with stage claims and citations populated from the local records. No matches return insufficient evidence without calling the provider.
- **Errors**. `404` for unavailable document selections, `502` for malformed or unknown model citations, `503` for unavailable comparison, and `504` for a provider timeout.

The legacy `/api/v1/memory/ask` route still returns `501`.
