# Institutional Memory Engine

**Institutional Memory Engine** — the living memory of an organization.

It connects organizational records and historical evidence into a traceable knowledge graph so analysts and engineering teams can inspect:

- **Organisational entities** (organizations, programs, commissions, organizational units, missions, decisions, findings, recommendations, implementations, technical components, and records)
- **Relationships** with separate human review (`proposed | verified | rejected`) and evidence availability (`supported | missing | unavailable`) states
- **Events and decisions** ordered on a chronological organizational timeline
- **Source documents** with canonical URLs, publishers, retrieval timestamps, SHA-256 checksums, and structured page/chapter text chunks
- **Evidence links** tying knowledge claims directly to verified source passages without duplicating text
- **Institutional insights** (`analyst_synthesis`) highlighting where later evidence diverges from earlier assumptions

### What This Product Is Not

- **Not an ERP system**
- **Not a project-management or task-tracking application**

---

## Current Case Study: Space Shuttle Safety Case Study

The application currently loads an independent historical reconstruction of organizational safety oversight across the NASA Space Shuttle Challenger (1986) and Columbia (2003) investigations, connecting Rogers Commission Chapter V findings and Recommendation IV, NASA's post-Challenger SRM&QA implementation (NMI 1103.9A), and the Columbia Accident Investigation Board (CAIB) Volume I retrospective assessment (including Chapter 5, Section 5.1, page 100 and Chapter 7 findings/recommendations `F7.4-1`, `F7.4-2`, `R7.5-1`, and `R7.5-2`).

> **Disclaimer:** This is an independent public-record research case study. It is not an official NASA information system, is not operated by NASA and does not represent NASA endorsement.

---

## Features & Current Scope

### Implemented Capabilities

- **Cookie-Based Authentication & Session Management:** Argon2id password hashing, PostgreSQL-backed opaque sessions (`HttpOnly`, `SameSite=Lax` cookie), HMAC-SHA256 CSRF protection held in memory, HMAC-keyed failed-login rate limiting, active session inspection, individual session revocation, and log-out-all.
- **Organization Membership & RBAC:** Strict organization-scoped access (`owner`, `admin`, `member`, `viewer`), where `viewer` is read-only and mutations attribute `reviewedBy` server-side from the authenticated user.
- **Interactive Knowledge Graph (`Cytoscape.js`):** Global and 1-hop local exploration, filtering by entity type, organizational unit/domain, and relationship type, plus an Entity Inspector displaying derived source citations and page locators.
- **Primary Source & Chunk Provenance Browser:** Displays verified NASA source URLs, publishers, publication dates, retrieval timestamps, SHA-256 checksums, and structured `SourceChunk` passages with printed page numbers and chapter/section headings.
- **Chronological Organizational Timeline:** Filterable sequence of historical events, formal directives, and documented assumption shifts.
- **Memory Intelligence & Insights:** Displays `analyst_synthesis` cards linking historical assumptions to later evidence with persistent human review state (`open | monitoring | reviewed`).
- **Evidence-Grounded Case Study Pipeline:** Reproducible local retrieval, cryptographic verification, substring validation, and idempotent PostgreSQL import via `backend/scripts/`.

### Deferred Capabilities (Planned Phase 5)

- **Interactive Document Upload & Extraction (`POST /api/v1/sources/upload`):** Currently returns HTTP `501 Not Implemented`; the Sources UI operates in read/inspect mode over PostgreSQL records.
- **Natural-Language Ask Memory Synthesis (`POST /api/v1/memory/ask`):** Currently returns HTTP `501 Not Implemented`; Ask Memory explicitly displays an unavailable state and shortcuts to Knowledge Graph, Timeline, Insights, and Sources rather than generating simulated answers.

---

## Architecture

- **Frontend (`frontend/`):** React 19 + TypeScript 7 + Vite 8 + Tailwind CSS 4 + Cytoscape.js (`HttpMemoryApi` only; no client mock mode).
- **Backend (`backend/`):** Python 3.13 + FastAPI modular monolith + Pydantic + Pydantic Settings (reads root `.env`).
- **Database (`PostgreSQL 17`):** SQLAlchemy 2.x + `psycopg` 3 + Alembic migrations (relational tables + `JSONB` metadata).
- **Security Model:** Server-managed opaque sessions (`user_sessions`), `OrganizationMembership` RBAC, strict `Origin` + `X-CSRF-Token` validation, and evidence-linked provenance (`source_chunks`, `relationship_evidence`, `insight_evidence`).

```text
Official sources (NASA public URLs)
  -> retrieval, SHA-256 verification & chunk validation (backend/scripts/)
  -> PostgreSQL 17 (sole runtime source of truth)
  -> FastAPI modular monolith (/api/v1)
  -> authenticated React + Cytoscape.js frontend
```

See [docs/architecture.md](docs/architecture.md) and [docs/api-contract.md](docs/api-contract.md) for architectural boundaries and endpoint contracts.

---

## Repository Structure

```text
institutional-memory-engine/
├── .env.example                        # Canonical environment template (backend + VITE_API_BASE_URL)
├── .gitignore                          # Excludes .env, .venv, node_modules, raw sources, uploads, dumps
├── pyproject.toml                      # Python 3.13 dependencies & pytest config
├── README.md
├── backend/
│   ├── alembic.ini                     # Alembic configuration
│   ├── alembic/versions/               # Schema migrations (initial, auth/sessions, provenance/classifications)
│   ├── app/
│   │   ├── main.py                     # FastAPI app factory & CORS configuration
│   │   ├── seed.py                     # CLI wrapper invoking Space Shuttle case-study importer
│   │   ├── create_user.py              # Interactive Argon2id user provisioning CLI
│   │   ├── api/                        # Dependencies & /api/v1 routers
│   │   ├── core/                       # Settings loader (config.py), database.py, security.py
│   │   ├── models/                     # SQLAlchemy ORM models & CheckConstraints
│   │   ├── schemas/                    # CamelModel Pydantic response/request contracts
│   │   └── services/                   # auth_service.py & memory_repository.py
│   ├── scripts/
│   │   ├── fetch_sources.py            # Downloads & SHA-256 verifies official NASA primary sources
│   │   ├── extract_sources.py          # Normalizes HTML/PDF text for verification
│   │   ├── import_case_study.py        # Idempotent PostgreSQL importer with substring checks
│   │   └── replace_demo_with_case_study.py
│   └── tests/                          # pytest suite (health, database, business API, auth, real dataset)
├── frontend/
│   ├── package.json
│   ├── vite.config.ts                  # Loads VITE_* from repo root .env & proxies /api -> 127.0.0.1:8000
│   └── src/
│       ├── context/AuthContext.tsx
│       ├── components/                 # Graph canvas, inspector, EvidenceModal, layout shell
│       ├── pages/                      # Login, Overview, KnowledgeGraph, AskMemory, Timeline, Insights, Sources, Settings
│       ├── services/api/               # ApiClient, AuthApi, AuthController, HttpMemoryApi
│       └── types/memory.ts             # Canonical frontend TypeScript interfaces
├── data/
│   ├── source_registry/                # Version-controlled manifest & structured case-study inputs
│   ├── raw_sources/                    # Gitignored local cache of downloaded NASA HTML/PDF reports
│   └── uploads/                        # Gitignored upload storage directory
└── docs/
    ├── TEAM_SETUP.md                   # Complete Windows PowerShell teammate setup guide
    ├── architecture.md                 # System architecture & security boundaries
    └── api-contract.md                 # HTTP/JSON endpoint specifications
```

---

## Quick Start

Follow the complete step-by-step setup instructions in **[docs/TEAM_SETUP.md](docs/TEAM_SETUP.md)** to:

1. Clone the `develop` branch and install Python 3.13 + Node.js dependencies.
2. Create your own local PostgreSQL `ime_user` role, `institutional_memory` database, and `institutional_memory_test` database.
3. Configure your local `.env` from `.env.example` (including URL-encoded database credentials and a fresh `LOGIN_RATE_LIMIT_PEPPER`).
4. Run Alembic migrations, download & import the official Space Shuttle Safety Case Study, provision your own `owner` account, and start both servers.

---

## Team Git Workflow

- **`main`:** Protected stable release branch (updated via reviewed Pull Requests from `develop`).
- **`develop`:** Shared team integration branch (teammates clone and branch off `develop`).
- **`feat/<scope>`:** Short-lived task branches created from up-to-date `develop` (for example `feat/gemini-memory`), verified locally with `pytest`, `alembic check`, and frontend checks, then merged into `develop` via Pull Request.

Never commit `.env`, database dumps (`.dump`, `.sql`), downloaded `data/raw_sources/`, or uploaded files. Never push directly to `main`.
