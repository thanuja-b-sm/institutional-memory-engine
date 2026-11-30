# API Contract

- **Base URL (Local Development):** `http://127.0.0.1:8000/api/v1` (relative `/api/v1` from the frontend)
- **Interactive Swagger UI:** `http://127.0.0.1:8000/docs`
- **Frontend Proxy Path:** Vite dev server (`http://127.0.0.1:5173`) proxies `/api` requests to `http://127.0.0.1:8000`.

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

### `GET /`

Returns basic service metadata and endpoint pointers.

**Response (`200 OK`):**

```json
{
  "service": "Institutional Memory Engine API",
  "version": "0.1.0",
  "api_prefix": "/api/v1",
  "health": "/api/v1/health",
  "docs": "/docs"
}
```

---

## Frontend-Integrated Target Endpoints (`/api/v1`)

The frontend `HttpMemoryApi` (`frontend/src/services/api/httpMemoryApi.ts`) targets the following endpoints when `VITE_DATA_MODE=api`:

| Method & Path | Request | Expected Response Type |
| :--- | :--- | :--- |
| `GET /api/v1/graph` | Optional `?organization_id=` | `GraphData` (`{ entities: Entity[], relationships: Relationship[] }`) |
| `GET /api/v1/graph/{id}` | Path `id`, optional `?organization_id=` | `EntityDetailData` or `GraphData` |
| `GET /api/v1/sources` | Optional `?organization_id=` | `Source[]` |
| `POST /api/v1/sources/upload` | `multipart/form-data` (`file`, `department`, optional `organization_id`) | `Source` |
| `POST /api/v1/memory/ask` | `{ question, conversation_id?, organization_id? }` | `AskMemoryResponse` (`{ message: ChatMessage, conversationId? }`) or `ChatMessage` |
| `GET /api/v1/timeline` | Optional `?organization_id=&category=&department=&q=` | `OrganizationalEvent[]` |
| `GET /api/v1/insights` | Optional `?organization_id=` | `MemoryInsight[]` |
| `PATCH /api/v1/insights/{id}` | `{ status, reviewed_by? }` | `MemoryInsight` |

---

## Unresolved API Response Assumptions

The following contract details are not yet finalized on the FastAPI backend and are documented here for backend alignment:

1. **CamelCase vs. snake_case JSON Field Casing:**
   - The frontend TypeScript interfaces (`frontend/src/types/memory.ts`) expect camelCase fields (e.g., `sourceId`, `targetId`, `createdAt`, `updatedAt`, `fileType`, `fileSizeKb`, `uploadedAt`, `rawExcerpt`, `extractedEntities`, `proposedRelationships`, `relatedDecisionId`).
   - FastAPI Pydantic schemas must either configure camelCase aliases (`alias_generator=to_camel`, `populate_by_name=True`) or the frontend HTTP adapter must add explicit response mappers once backend schemas are finalized.
2. **`GET /api/v1/graph/{id}` Payload Shape:**
   - `HttpMemoryApi` currently supports either `EntityDetailData` (`{ entity, connectedEntities, relatedDecisions, supportingDocuments }`), `GraphData` (`{ entities, relationships }`), or `{ entity, entities?, relationships? }`. Backend should standardize one canonical response model.
3. **Workspace / Organization Listing (`getOrganization`):**
   - No `/api/v1/organizations` endpoint is included in the initial endpoint list; `HttpMemoryApi.getOrganization()` currently returns a static primary workspace descriptor (`Institutional Memory Workspace`).
4. **Overview & Conversations / Notifications Hydration:**
   - `HttpMemoryApi.getOverview()` composes `GET /graph`, `GET /sources`, `GET /timeline`, and `GET /insights` concurrently and initializes `conversations` and `notifications` as empty arrays until dedicated `/memory/conversations` or `/notifications` endpoints are specified.
5. **Source Reprocessing (`Retry` / `Process`):**
   - `HttpMemoryApi` does not assume an unapproved `/sources/{id}/reprocess` endpoint; clicking retry/process in `api` mode surfaces an explicit error message rather than falling back to mock behavior.
6. **Upload Multipart Field Names:**
   - `HttpMemoryApi.uploadSource()` sends multipart fields `file`, `department`, and optional `organization_id` without manually setting `Content-Type`.
