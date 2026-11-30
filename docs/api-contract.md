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

## Implemented Business Endpoints (`/api/v1`, camelCase JSON)

### `GET /api/v1/organization`
- **Query:** `organizationId?: string` (defaults to `org-nexora`)
- **Response (`200 OK`):** `Organization` (`{ id, name, subtitle, isDemo, isEmpty?, region }`), `404` if missing.

### `GET /api/v1/overview`
- **Query:** `organizationId?: string` (defaults to `org-nexora`)
- **Response (`200 OK`):** `OverviewData` (`{ organization, organizations, entities, relationships, sources, events, insights, conversations, notifications, stats, recentDecisions, recentEvents }`) where `stats` includes `totalEntities`, `totalRelationships`, `evidenceSupportedRelationships` (actual `evidence_status == "supported"` count), `totalSources`, `totalEvents`, `openInsights`.

### `GET /api/v1/graph`
- **Query:** `organizationId?: string`
- **Response (`200 OK`):** `GraphData` (`{ entities: Entity[], relationships: Relationship[] }`)
  - `Relationship` preserves `sourceId`, `targetId`, `sourceEntityId`, `targetEntityId`, `verified`, `reviewStatus` (`proposed | verified | rejected`), `evidenceStatus` (`supported | missing | unavailable`), `confidence`, `metadata`, and `evidenceRef` (only when available).

### `GET /api/v1/graph/{entity_id}`
- **Path:** `entity_id`
- **Query:** `organizationId?: string`
- **Response (`200 OK`):** `EntityDetailData` (`{ entity, connectedEntities: [{ entity, relationship, direction }], relatedDecisions, supportingDocuments }`), `404` if unknown.

### `GET /api/v1/graph/{entity_id}/neighborhood`
- **Path:** `entity_id`
- **Query:** `organizationId?: string`
- **Response (`200 OK`):** `GraphData` (`{ entities: Entity[], relationships: Relationship[] }`), 1-hop neighborhood preserving edge direction, `404` if unknown.

### `GET /api/v1/sources`
- **Query:** `organizationId?: string`, `status?: SourceStatus`, `department?: string`, `fileType?: string`
- **Response (`200 OK`):** `Source[]`

### `GET /api/v1/timeline`
- **Query:** `organizationId?: string`, `department?: string`, `eventType?: string`, `search?: string`, `startDate?: datetime`, `endDate?: datetime`
- **Response (`200 OK`):** `OrganizationalEvent[]` ordered descending by `occurredAt`.

### `GET /api/v1/insights`
- **Query:** `organizationId?: string`, `status?: InsightStatus`
- **Response (`200 OK`):** `MemoryInsight[]` including `evidence` items with established `pageNumber` and `excerpt` only.

### `PATCH /api/v1/insights/{insight_id}`
- **Path:** `insight_id`
- **Query:** `organizationId?: string`
- **Request:** `{ status: "open" | "monitoring" | "reviewed", reviewedBy?: string }`
- **Response (`200 OK`):** Updated `MemoryInsight` persisted in PostgreSQL (`404` if unknown, `422` if invalid status).

---

## Deferred Endpoints (`501 Not Implemented` until Phase 5)

- `POST /api/v1/sources/upload` — Returns `501 Not Implemented` (`Document upload and Gemini extraction are deferred to Phase 5.`).
- `POST /api/v1/memory/ask` — Returns `501 Not Implemented` (`Ask Memory AI reasoning is deferred to Phase 5 (Gemini integration).`).
