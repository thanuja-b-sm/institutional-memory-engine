# API Contract

- **Base URL (Local Development):** `http://localhost:8000/api/v1`
- **Interactive Swagger UI:** `http://localhost:8000/docs`
- **Frontend Proxy Path:** Vite dev server (`http://localhost:5173`) proxies `/api` requests to `http://127.0.0.1:8000`.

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

## Future Endpoint Namespaces (Planned)

Future feature phases will extend `/api/v1` for:
- `/api/v1/ingest` — Document and system event ingestion
- `/api/v1/graph` — Organizational knowledge graph retrieval (Cytoscape-compatible payloads)
- `/api/v1/ask` — Grounded "Ask Your Organization" assistant
- `/api/v1/timeline` — Organizational decision and event timeline
- `/api/v1/drift` — Memory drift detection alerts
