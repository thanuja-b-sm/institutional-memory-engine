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

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, Cytoscape.js (generated via Google AI Studio and integrated into `frontend/`)
- **Backend:** Python 3.13, FastAPI, Pydantic, Pydantic Settings, SQLAlchemy
- **Database:** PostgreSQL 17 (`psycopg` 3, PostgreSQL `JSONB`)
- **AI:** Google Gemini API via the official `google-genai` Python SDK (default configurable model: `gemini-3.8-flash`)
- **Architecture:** Single React frontend + single FastAPI modular monolith backend + single PostgreSQL database (no microservices)

---

## Repository Structure

```text
institutional-memory-engine/
├── .editorconfig
├── .gitattributes
├── .gitignore
├── .env.example
├── README.md
├── pyproject.toml
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── core/config.py
│   │   └── api/v1/
│   │       ├── router.py
│   │       └── health.py
│   └── tests/
│       └── test_health.py
├── frontend/
│   └── README.md
├── data/
│   ├── sample/
│   └── uploads/        # Runtime uploads (gitignored)
├── docs/
│   ├── architecture.md
│   └── api-contract.md
└── scripts/
```

---

## Local Development Setup (Windows PowerShell)

### 1. Prerequisites
- **Git** (`2.49+`)
- **Python 3.13** via Windows `py` launcher (`py -3.13 --version` -> `Python 3.13.x`)
  - *Note:* Do **not** use Python 3.14 or the `python3` Windows Store alias.
- **Node.js & npm** (for upcoming `frontend/` development; Vite runs on port `5173`)
- **PostgreSQL 17** running locally (`postgresql-x64-17` service)

### 2. Python Virtual Environment Setup
From the repository root:

```powershell
py -3.13 -m venv backend/.venv
backend\.venv\Scripts\python.exe --version
```

Install runtime and development dependencies from `pyproject.toml`:

```powershell
backend\.venv\Scripts\python.exe -m pip install -e ".[dev]"
```

### 3. Environment Variables Setup
Copy `.env.example` to `.env` in the repository root and set your local values:

```powershell
Copy-Item .env.example .env
```

Required local settings to customize in `.env`:
- `DATABASE_URL`: PostgreSQL connection string using the non-superuser `ime_user` role
- `GEMINI_API_KEY`: Your Google Gemini API key (used **only** by the FastAPI backend)
- `GEMINI_MODEL`: Defaults to `gemini-3.8-flash` (configurable)

> **Security Rule:** Never commit `.env`, `.env.local`, database dumps, or real organizational documents. Never expose `GEMINI_API_KEY` in `frontend/` code or `VITE_*` variables.

### 4. PostgreSQL 17 Setup
Use the existing running PostgreSQL 17 installation rather than installing a second database server or using the `postgres` superuser as the application account.

Locate `psql` at:

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" --version
```

Connect locally as the PostgreSQL administrator (you will be prompted locally for your Postgres password) and create a dedicated application role and database:

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -h localhost -p 5432
```

Inside `psql`, run (replacing `YOUR_STRONG_PASSWORD` locally):

```sql
CREATE ROLE ime_user WITH LOGIN PASSWORD 'YOUR_STRONG_PASSWORD';
CREATE DATABASE institutional_memory OWNER ime_user;
GRANT ALL PRIVILEGES ON DATABASE institutional_memory TO ime_user;
\q
```

Verify the application account connection:

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U ime_user -d institutional_memory -h localhost -p 5432 -c "SELECT version();"
```

Then update `DATABASE_URL` in your local `.env`:

```dotenv
DATABASE_URL=postgresql+psycopg://ime_user:YOUR_STRONG_PASSWORD@localhost:5432/institutional_memory
```

### 5. Running the Backend & Tests

Start the FastAPI development server from the repository root:

```powershell
backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --reload --host 127.0.0.1 --port 8000
```

Verify the health endpoint:
- `GET http://127.0.0.1:8000/api/v1/health`
- Interactive OpenAPI docs: `http://127.0.0.1:8000/docs`

Run automated tests:

```powershell
backend\.venv\Scripts\python.exe -m pytest
```

---

## Git Collaboration Guidelines

1. Branch off `main` for each feature (`feat/kg-schema`, `feat/gemini-ingest`, `feat/ui-graph`, etc.).
2. Keep commits small, focused, and verified with `pytest` before merging.
3. Never commit `.env`, `.venv/`, `node_modules/`, or files in `data/uploads/`.
4. Keep `pyproject.toml` as the single Python dependency source of truth.
5. Never force-push `main` or overwrite shared commit history.
