# Institutional Memory Engine

**Institutional Memory Engine** is an AI-powered Organizational Business Intelligence and Memory Layer.

It connects information from existing business systems, documents, decisions, people, processes, and events into a continuously evolving organizational knowledge graph to help teams understand:

- **What is happening** across the organization
- **Why it is happening** and how business activities connect
- **Why previous decisions were made** (decision provenance)
- **Whether new evidence challenges old assumptions** (memory drift detection)

### Signature Capabilities
- Organizational Knowledge Graph
- Intelligent Document and Data Ingestion
- Ask Your Organization (AI assistant)
- Organizational Timeline
- Memory Drift Detection

### What This Product Is Not
- Not an ERP system
- Not another project management or task-tracking application

---

## Technology Stack

- **Frontend:** React 19, TypeScript 7, Vite 8, Tailwind CSS 4, Cytoscape.js (`frontend/`)
- **Backend:** Python 3.13, FastAPI, Pydantic, Pydantic Settings, SQLAlchemy 2.x, Alembic (`backend/`)
- **Database:** PostgreSQL 17 (`psycopg` 3, PostgreSQL `JSONB`)
- **AI (Planned Phase 5):** Google Gemini API via the official `google-genai` Python SDK (default configurable model: `gemini-3.8-flash`)
- **Architecture:** Single React frontend + single FastAPI modular monolith backend + single PostgreSQL database

---

## Repository Structure

```text
institutional-memory-engine/
├── .editorconfig
├── .gitattributes
├── .gitignore
├── .env.example                 # Canonical root environment template (shared by backend + Vite)
├── README.md
├── pyproject.toml               # Python dependencies and pytest config
├── backend/
│   ├── alembic.ini
│   ├── alembic/                 # Database migrations (env.py + versions/)
│   ├── app/
│   │   ├── main.py
│   │   ├── seed.py              # Idempotent Space Shuttle Safety Case Study seeder (python -m app.seed)
│   │   ├── api/v1/              # FastAPI routers (health, auth, organization, overview, graph, sources, timeline, insights, memory)
│   │   ├── core/                # config.py (root .env loader), database.py & auth security
│   │   ├── models/              # SQLAlchemy 2.x ORM models + PostgreSQL JSONB
│   │   ├── schemas/             # CamelModel Pydantic response/request contracts
│   │   └── services/            # memory_repository.py query & persistence layer
│   ├── scripts/
│   │   ├── fetch_sources.py     # Downloads & SHA-256 verifies official NASA primary sources
│   │   ├── extract_sources.py   # Verifies curated chunk excerpts against local downloaded files
│   │   └── import_case_study.py # Idempotently imports Space Shuttle Safety Case Study into PostgreSQL
│   └── tests/                   # pytest suite (health, auth, config, real dataset, business APIs)
├── frontend/
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts           # Reads VITE_* from root .env; proxies /api -> http://127.0.0.1:8000
│   └── src/
│       ├── context/             # AuthContext session bootstrap & login/logout state
│       ├── pages/               # Overview, Knowledge Graph, Ask Memory, Timeline, Insights, Sources, Settings, Login
│       ├── services/            # HttpMemoryApi, authApi & graph/timeline helper services
│       └── types/               # TypeScript contracts (memory.ts)
├── data/
│   ├── source_registry/         # Official NASA source manifest & structured Space Shuttle Safety Case Study JSON
│   ├── raw_sources/             # Downloaded NASA reports (gitignored; fetched via fetch_sources.py)
│   └── uploads/                 # Runtime uploads (gitignored)
└── docs/
    ├── architecture.md
    └── api-contract.md
```

---

## Local Development Setup (Windows PowerShell)

### 1. Prerequisites
- **Git** (`2.49+`)
- **Python 3.13** via Windows `py` launcher (`py -3.13 --version` -> `Python 3.13.x`)
  - *Note:* Do **not** use Python 3.14 or the `python3` Windows Store alias.
- **Node.js & npm** (for `frontend/` development; Vite runs on port `5173`)
- **PostgreSQL 17** running locally (`postgresql-x64-17` service)

### 2. Python Virtual Environment Setup
From the repository root:

```powershell
py -3.13 -m venv backend/.venv
backend\.venv\Scripts\python.exe --version
backend\.venv\Scripts\python.exe -m pip install -e ".[dev]"
```

### 3. Single Root Environment Configuration
Copy `.env.example` to `.env` in the repository root (do **not** create a separate `frontend/.env`; `frontend/vite.config.ts` reads `VITE_*` variables directly from the repository root `.env`):

```powershell
Copy-Item .env.example .env
```

Key settings in root `.env`:
- `DATABASE_URL`: PostgreSQL connection string for the `ime_user` role (`institutional_memory`)
- `TEST_DATABASE_URL`: Dedicated test database connection string (`institutional_memory_test`)
- `VITE_API_BASE_URL`: Frontend API base path (defaults to `/api/v1` through Vite's `/api` proxy)
- `LOGIN_RATE_LIMIT_PEPPER`: Secret server-side HMAC key for login failure throttling
- `UPLOAD_DIR`: Relative paths (default `data/uploads`) resolve against the repository root regardless of working directory
- `GEMINI_API_KEY` / `GEMINI_MODEL`: Backend-only Gemini configuration (deferred to Phase 5)

> **Security Rule:** Never commit `.env`, `.env.local`, database dumps, or downloaded/uploaded source files. Never expose `GEMINI_API_KEY` or `LOGIN_RATE_LIMIT_PEPPER` in `frontend/` code or `VITE_*` variables.

### 4. PostgreSQL 17, Migrations, and Historical Case Study Dataset
Create the `ime_user` role, `institutional_memory` database, and `institutional_memory_test` test database in PostgreSQL 17:

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -h localhost -p 5432
```

Inside `psql`, run (replacing `YOUR_STRONG_PASSWORD` locally):

```sql
CREATE ROLE ime_user WITH LOGIN PASSWORD 'YOUR_STRONG_PASSWORD';
CREATE DATABASE institutional_memory OWNER ime_user;
CREATE DATABASE institutional_memory_test OWNER ime_user;
GRANT ALL PRIVILEGES ON DATABASE institutional_memory TO ime_user;
GRANT ALL PRIVILEGES ON DATABASE institutional_memory_test TO ime_user;
\q
```

Apply Alembic migrations, download official NASA primary documents, verify excerpts, and populate the **Space Shuttle Safety Case Study** (`org-space-shuttle-case-study`):

```powershell
backend\.venv\Scripts\alembic.exe -c backend/alembic.ini upgrade head
backend\.venv\Scripts\python.exe backend\scripts\fetch_sources.py
backend\.venv\Scripts\python.exe backend\scripts\extract_sources.py
Push-Location backend
.\.venv\Scripts\python.exe -m app.seed
Pop-Location
```

Verify migration state against PostgreSQL models:

```powershell
backend\.venv\Scripts\alembic.exe -c backend/alembic.ini check
```

### 4b. Provisioning Authenticated User Accounts (CLI)
There is no public signup endpoint. Provision user accounts securely via the backend CLI (passwords are prompted interactively via `getpass`, minimum 12 characters, hashed with Argon2id):

```powershell
Push-Location backend
.\.venv\Scripts\python.exe -m app.create_user --email analyst@organization.local --name "Case Analyst" --org org-space-shuttle-case-study --role owner
Pop-Location
```

Supported roles: `owner`, `admin`, `member`, `viewer` (`viewer` is read-only and cannot modify insight statuses). Set `LOGIN_RATE_LIMIT_PEPPER` in your root `.env` (never expose it via `VITE_*`). Note: failed login rate-limiting (5 attempts per 15-minute window) keys buckets by HMAC-SHA256 of normalized lowercase email to avoid storing caller IP addresses behind local proxies; as a deliberate trade-off, repeated invalid guesses targeting a known email temporarily throttle that email for 15 minutes.

### 5. Running the Backend, Frontend, and Tests

Start the FastAPI development server from the repository root:

```powershell
backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --reload --host 127.0.0.1 --port 8000
```

Verify backend endpoints:
- `GET http://127.0.0.1:8000/api/v1/health`
- `GET http://127.0.0.1:8000/api/v1/health/ready`
- Interactive OpenAPI docs (non-production only): `http://127.0.0.1:8000/docs`

Install frontend dependencies and start the Vite dev server (`http://127.0.0.1:5173`):

```powershell
Push-Location frontend
npm install
npm run dev
Pop-Location
```

Runtime architecture:
- React communicates exclusively with FastAPI + PostgreSQL (`/api/v1`) via `HttpMemoryApi` through Vite's `/api` proxy, gated by cookie/CSRF authentication (`/api/v1/auth/*`). Features deferred to Phase 5 (`POST /api/v1/sources/upload`, `POST /api/v1/memory/ask`) return `501`, and unsupported client actions (`reprocessSource`) are disabled via `MemoryApi.capabilities`.

Run automated backend and frontend verification checks:

```powershell
# Backend tests (runs against institutional_memory_test)
backend\.venv\Scripts\python.exe -m pytest -v

# Frontend typecheck, unit tests, and production bundle
Push-Location frontend
npm run typecheck
npm test
npm run build
Pop-Location
```

---

## Git Collaboration Guidelines

1. Branch off `main` for each feature (`feat/kg-schema`, `feat/gemini-ingest`, `feat/ui-graph`, etc.).
2. Keep commits small, focused, and verified with `pytest` and frontend checks before merging.
3. Never commit `.env`, `.venv/`, `node_modules/`, or files in `data/uploads/`.
4. Keep `pyproject.toml` as the single Python dependency source of truth.
5. Never force-push `main` or overwrite shared commit history.
