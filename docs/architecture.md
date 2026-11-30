# Architecture Overview

Institutional Memory Engine follows a **modular monolith** architecture optimized for rapid hackathon iteration and clean separation of concerns.

## Core System Components

```text
+-----------------------------------+
|  React + TypeScript + Vite        |
|  Tailwind CSS + Cytoscape.js      |
|  (frontend/ - Port 5173)          |
+-----------------+-----------------+
                  | HTTP/JSON via /api/v1 (Vite proxy in dev)
                  v
+-----------------------------------+
|  FastAPI Modular Monolith         |
|  Pydantic + Pydantic Settings     |
|  SQLAlchemy + psycopg 3           |
|  (backend/ - Port 8000)           |
+--------+-----------------+--------+
         |                 |
         | SQL + JSONB     | official google-genai SDK
         v                 v
+----------------+  +---------------+
| PostgreSQL 17  |  | Google Gemini |
| (Port 5432)    |  | (Configurable |
|                |  |  model)       |
+----------------+  +---------------+
```

## Architectural Boundaries

1. **Single Frontend (`frontend/`):**
   - Built with React, TypeScript, Vite, Tailwind CSS, and Cytoscape.js.
   - Communicates exclusively with FastAPI under `/api/v1`.
   - Must **never** embed Gemini API keys or call Gemini directly from the browser.

2. **Single Primary Backend (`backend/`):**
   - Python 3.13 + FastAPI + Pydantic.
   - Owns all ingestion pipelines, knowledge graph persistence, timeline queries, memory drift detection, and Gemini API orchestration.
   - Configuration loaded cleanly via `pydantic-settings` from the root `.env` file.

3. **Single Database (`PostgreSQL 17`):**
   - Accessed via SQLAlchemy and `psycopg` 3 (`postgresql+psycopg://`).
   - Uses relational tables combined with PostgreSQL `JSONB` for flexible node/edge metadata and provenance attributes.

4. **AI Layer (`google-genai`):**
   - Uses the official `google-genai` Python SDK.
   - Default model `gemini-3.8-flash`, configurable via `GEMINI_MODEL` in `.env`.

## Explicitly Out of Scope
To prevent fragmentation and operational overhead, this repository intentionally avoids Next.js, Express/Node backends, Firebase/Supabase backends, Neo4j, Redis, Celery, and microservices.
