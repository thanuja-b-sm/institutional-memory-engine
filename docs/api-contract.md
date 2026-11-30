# API Contract

- **Base URL (Local Development):** `http://127.0.0.1:8000/api/v1` (relative `/api/v1` from the frontend)
- **Interactive Swagger UI:** `http://127.0.0.1:8000/docs`
- **Frontend Proxy Path:** Vite dev server (`http://127.0.0.1:5173`) proxies `/api` requests to `http://127.0.0.1:8000`.
- **JSON Serialization Convention:** All new `/api/v1` Pydantic response models inherit `CamelModel` (`backend/app/schemas/base.py`), using `alias_generator=to_camel` and `populate_by_name=True` to match frontend TypeScript interfaces in `frontend/src/types/memory.ts`. *(Legacy `/api/v1/health` preserves `api_prefix` for backward compatibility.)*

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

## Planned Business Endpoints (`/api/v1`, camelCase JSON)

> **Status:** Planned contracts for subsequent backend API implementation phases. Not implemented in Mission BE-01.

### `GET /api/v1/organization`
- **Query:** `organizationId?: string`
- **Response (`200 OK`):** `Organization` (`{ id, name, subtitle, isDemo, isEmpty?, region }`)

### `GET /api/v1/overview`
- **Query:** `organizationId?: string`
- **Response (`200 OK`):** `OverviewData` (`{ organization, organizations, entities, relationships, sources, events, insights, conversations, notifications }`)

### `GET /api/v1/graph`
- **Query:** `organizationId?: string`
- **Response (`200 OK`):** `GraphData` (`{ entities: Entity[], relationships: Relationship[] }`)
  - `Relationship` serialization maps backend `review_status` (`proposed | verified | rejected`) and `evidence_status` (`supported | missing | unavailable`) cleanly alongside `verified` / `evidenceRef` fields.

### `GET /api/v1/graph/{id}`
- **Path:** `id` (entity ID)
- **Query:** `organizationId?: string`
- **Response (`200 OK`):** `EntityDetailData` (`{ entity, connectedEntities: [{ entity, relationship, direction }], relatedDecisions, supportingDocuments }`)

### `GET /api/v1/graph/{id}/neighborhood`
- **Path:** `id` (focal entity ID)
- **Query:** `organizationId?: string`, `hops?: number` (default `1`)
- **Response (`200 OK`):** `GraphData` (`{ entities: Entity[], relationships: Relationship[] }`)

### `GET /api/v1/sources`
- **Query:** `organizationId?: string`, `status?: SourceStatus`
- **Response (`200 OK`):** `Source[]`

### `POST /api/v1/sources/upload`
- **Request:** `multipart/form-data` with `file` (PDF/DOCX/TXT/CSV, max 25 MB), `department`, optional `organizationId`
- **Response (`201 Created` / `200 OK`):** `Source` (`status: "pending" | "processing" | "completed" | "failed"`)

### `POST /api/v1/memory/ask`
- **Request:** `{ question: string, conversationId?: string, organizationId?: string }`
- **Response (`200 OK`):** `{ message: ChatMessage, conversationId?: string }` where `ChatMessage` includes `summary`, `causalChain`, `entityIds`, `citations`, `focusSubgraphIds`, `caveat`.

### `GET /api/v1/timeline`
- **Query:** `organizationId?: string`, `category?: EventCategory | "all"`, `department?: Department | "all"`, `q?: string`
- **Response (`200 OK`):** `OrganizationalEvent[]` ordered descending by `occurredAt`

### `GET /api/v1/insights`
- **Query:** `organizationId?: string`, `status?: InsightStatus`
- **Response (`200 OK`):** `MemoryInsight[]`

### `PATCH /api/v1/insights/{id}`
- **Path:** `id` (insight ID)
- **Request:** `{ status: "open" | "monitoring" | "reviewed", reviewedBy?: string }`
- **Response (`200 OK`):** Updated `MemoryInsight`
