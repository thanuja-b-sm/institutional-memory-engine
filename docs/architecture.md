# Architecture Overview

Institutional Memory Engine follows a **single modular monolith** architecture with strict API-only communication and **PostgreSQL 17** as the sole runtime source of truth.

## System Topology

```text
+-----------------------------------+
|  React 19 + TypeScript 7 + Vite   |
|  Tailwind CSS 4 + Cytoscape.js    |
|  (frontend/ - Port 5173)          |
+-----------------+-----------------+
                  | HTTP/JSON over /api/v1 (Vite proxy in dev)
                  | Cookie: ime_session (HttpOnly) + Header: X-CSRF-Token
                  v
+-----------------------------------+
|  FastAPI Modular Monolith         |
|  Pydantic v2 + Settings           |
|  SQLAlchemy 2.x + psycopg 3       |
|  Argon2id + HMAC Session Security |
|  (backend/ - Port 8000)           |
+--------+-----------------+--------+
         |                 |
         | SQL + JSONB     | Deferred Phase 5 (501 Not Implemented)
         v                 v
+----------------+  +--------------------------+
| PostgreSQL 17  |  | Google Gemini API        |
| (Port 5432)    |  | google-genai Python SDK  |
+----------------+  +--------------------------+
```

---

## Architectural Principles

1. **API-Only Runtime (Zero Client Mock Mode):**
   - `frontend/` always instantiates `HttpMemoryApi` via [memoryApiFactory.ts](../frontend/src/services/api/memoryApiFactory.ts).
   - Network or API failures render explicit error states with retry actions instead of falling back to synthetic client data.
   - `frontend/` communicates exclusively with `/api/v1` and never holds `GEMINI_API_KEY`, database credentials, or browser-side AI SDKs.

2. **PostgreSQL as Sole Runtime Source of Truth:**
   - All entities, directional relationships, source documents, extracted chunks, evidence links, timeline events, analytical insights, users, memberships, sessions, and login rate-limit buckets reside in PostgreSQL 17.
   - Version-controlled JSON files under `data/source_registry/` (`space_shuttle_sources.json`, `space_shuttle_case_study.json`) are offline curation and ingestion manifests—**not** a runtime data store. The API never reads `data/source_registry/` or `data/raw_sources/` to serve requests.

3. **Authentication & Session Lifecycle (`AUTH-01`):**
   - Passwords are hashed with **Argon2id** via `pwdlib[argon2]` in [security.py](../backend/app/core/security.py); accounts are provisioned strictly through [create_user.py](../backend/app/create_user.py) (no public signup endpoint).
   - Login (`POST /api/v1/auth/login`) enforces exact `Origin` validation and PostgreSQL-backed login throttling (`login_rate_limits`, keyed by `HMAC-SHA256(LOGIN_RATE_LIMIT_PEPPER, normalized_email)`).
   - Server sessions (`user_sessions`) store only the SHA-256 hash of an opaque 32-byte token issued via host-only cookie `ime_session` (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure=True` when `APP_ENV=production`).
   - CSRF tokens are deterministically derived via `HMAC-SHA256(raw_session_token, context)` (hash stored on `user_sessions`), returned in JSON on `/login` and `/auth/me` without mutating the DB record (multi-tab safe), and retained exclusively in JavaScript memory (`ApiClient`).
   - Idle timeout (`12` hours default, sliding) and absolute timeout (`7` days default, fixed) are enforced server-side.

4. **Organization-Scoped Authorization (RBAC):**
   - Every business endpoint under `/api/v1` requires a valid session and an explicit or unambiguous `OrganizationMembership` (`owner`, `admin`, `member`, `viewer`).
   - `viewer` has read-only access and receives `403 Forbidden` on state-changing routes (`PATCH /api/v1/insights/{insight_id}`, `POST /api/v1/sources/upload`, `POST /api/v1/memory/ask`).
   - Multi-organization users must pass explicit `organizationId` (`400 Bad Request` if omitted; `403 Forbidden` if unauthorized).

5. **Evidence & Provenance Model (`REAL-DATA-01`):**
   - `organizations.disclaimer` stores the non-official case-study disclaimer.
   - `sources` stores bibliographic & retrieval provenance (`source_url`, `publisher`, `publication_date`, `citation_text`, `checksum_sha256`, `retrieved_at`).
   - `source_chunks` stores verbatim excerpts anchored by `page_number`, `chapter_section`, and `heading`.
   - `relationship_evidence` and `insight_evidence` link claims directly via `source_id` + `source_chunk_id` foreign keys instead of duplicating quote text, and enforce an `evidence_classification` `CheckConstraint`:
     - `documented_fact`
     - `investigation_finding`
     - `formal_recommendation`
     - `documented_implementation`
     - `analyst_synthesis`
     - `unknown`
   - Application-created `memory_insights` are constrained to `evidence_classification = 'analyst_synthesis'`, keeping analytical synthesis visibly distinct from primary historical facts.
   - Relationship `review_status` (`proposed | verified | rejected`) and `evidence_status` (`supported | missing | unavailable`) remain independent; unestablished confidence values remain `NULL` (`null` in JSON) rather than fabricated floats.

6. **Public-Record Ingestion Pipeline (`backend/scripts/`):**
   - `fetch_sources.py` downloads official `https://www.nasa.gov/...` documents into gitignored `data/raw_sources/` and records SHA-256 checksums + UTC retrieval timestamps in `retrieval_receipts.json`.
   - `extract_sources.py` normalizes HTML and PDF text with `pypdf` for locator inspection.
   - `import_case_study.py` validates every curated chunk's `verify_substring` verbatim against local `data/raw_sources/` files and idempotently upserts `organizations`, `sources`, `source_chunks`, `entities`, `relationships`, `relationship_evidence`, `events`, `event_entities`, `memory_insights`, and `insight_evidence` inside PostgreSQL.

7. **Deferred AI & Interactive Ingestion (Planned Phase 5):**
   - `POST /api/v1/sources/upload` and `POST /api/v1/memory/ask` enforce full authentication, CSRF, `Origin`, and write-role authorization checks, then return `501 Not Implemented` until Phase 5 Gemini (`google-genai`) orchestration is enabled.
   - Frontend capabilities (`MemoryApi.capabilities`) disable unsupported interactive upload/query submissions cleanly without simulated responses.

---

## Explicitly Out of Scope

To prevent fragmentation and unnecessary operational complexity, this repository intentionally avoids Next.js, Express/Node API backends, Firebase/Supabase auth backends, Neo4j, Redis, Celery, client-side mock datasets, and microservice splits.
