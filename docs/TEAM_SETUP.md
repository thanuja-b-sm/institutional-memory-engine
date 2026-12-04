# Teammate Setup Guide (Windows PowerShell)

Complete, self-contained local development onboarding guide for **Institutional Memory Engine** on Windows PowerShell.

Every teammate maintains **local-only** PostgreSQL credentials, a **local-only** `.env`, and a **local-only** application account. Do not share or reuse another developer's password, `.env`, database backup, or login account.

---

## Section A — Prerequisites

Verify each required tool in PowerShell before cloning:

| Component | Required Version | Verification Command |
| :--- | :--- | :--- |
| **Git** | `2.49+` | `git --version` |
| **Python** | `3.13.x` (`>=3.13,<3.14` via `py -3.13`) | `py -3.13 --version` |
| **Node.js & npm** | Node.js `v24+`, npm `11+` | `node --version; npm --version` |
| **PostgreSQL** | `17.x` server + `psql` CLI | `psql --version` |

Notes for Windows:
- **Python:** Use the Windows `py -3.13` launcher explicitly. Do **not** use Python 3.14 or the Microsoft Store `python3` alias (`pyproject.toml` pins `requires-python = ">=3.13,<3.14"`).
- **PostgreSQL CLI (`psql`):** If `psql --version` is not recognized, either add `C:\Program Files\PostgreSQL\17\bin` to your user `PATH` or invoke `"C:\Program Files\PostgreSQL\17\bin\psql.exe"`. Confirm the Windows service (`postgresql-x64-17`) is running.

---

## Section B — Clone the `develop` Branch

Shared team development happens on `develop`. Clone `develop` directly from the repository root location of your choice:

```powershell
git clone --branch develop https://github.com/thanuja-b-sm/institutional-memory-engine.git
Set-Location institutional-memory-engine
```

To pull subsequent updates onto your local `develop` branch:

```powershell
git checkout develop
git pull origin develop
```

Confirm you are on `develop`:

```powershell
git branch --show-current
```

---

## Section C — Python Virtual Environment

From the **repository root**, create the virtual environment at `backend/.venv`, upgrade `pip`, and install project + dev dependencies from `pyproject.toml`:

```powershell
py -3.13 -m venv backend/.venv
backend\.venv\Scripts\python.exe -m pip install --upgrade pip
backend\.venv\Scripts\python.exe -m pip install -e ".[dev]"
```

Verify the virtual environment Python version:

```powershell
backend\.venv\Scripts\python.exe --version
```

---

## Section D — Frontend Dependencies

Requires Node.js `v24+` and npm `11+`. Install locked dependencies reproducibly using `npm ci` (do **not** use `npm install`):

```powershell
Set-Location frontend
npm ci
Set-Location ..
```

---

## Section E — PostgreSQL Role and Databases

Each teammate creates their own local **non-superuser** PostgreSQL role named `ime_user` and two dedicated databases:

- **`institutional_memory`**: Runtime development database serving the FastAPI backend and React UI.
- **`institutional_memory_test`**: Dedicated isolated database truncated and migrated automatically by `pytest` (`TEST_DATABASE_URL`).

Connect interactively as your local PostgreSQL administrator (`postgres`):

```powershell
psql -U postgres -h 127.0.0.1 -p 5432
```

Inside `psql`, run the following statements (password is set **interactively** via `\password` so it is never placed in SQL scripts, shell history, or commits):

```sql
CREATE ROLE ime_user WITH LOGIN;
\password ime_user
CREATE DATABASE institutional_memory OWNER ime_user;
CREATE DATABASE institutional_memory_test OWNER ime_user;
\q
```

If `ime_user` already exists locally and you need to reset its password or ensure non-superuser login status without duplicating the role:

```sql
ALTER ROLE ime_user WITH LOGIN NOSUPERUSER;
\password ime_user
```

Verify that `ime_user` can authenticate to **both** databases:

```powershell
psql -U ime_user -h 127.0.0.1 -p 5432 -d institutional_memory -c "SELECT current_user, current_database();"
psql -U ime_user -h 127.0.0.1 -p 5432 -d institutional_memory_test -c "SELECT current_user, current_database();"
```

---

## Section F — Root `.env` Configuration

Copy the root template to `.env` (do **not** create `frontend/.env`; Vite reads `VITE_*` variables directly from the repository root `.env`):

```powershell
Copy-Item .env.example .env
```

### Required & Configured Variables (`backend/app/core/config.py` + `frontend/vite.config.ts`)

| Variable | Scope | Purpose / Expected Value |
| :--- | :--- | :--- |
| `APP_ENV` | Backend | Environment mode: `development`, `staging`, `production`, or `test`. Local HTTP requires `development` (`production` forces `https://` origin + `Secure` cookies). |
| `APP_PUBLIC_ORIGIN` | Backend | Exact primary browser origin allowed for state-changing requests (`http://127.0.0.1:5173`). |
| `CORS_ORIGINS` | Backend | Comma-separated origin allowlist (`http://127.0.0.1:5173,http://localhost:5173`). Wildcard `*` is forbidden. |
| `DATABASE_URL` | Backend | Runtime PostgreSQL URL (`postgresql+psycopg://ime_user:URL_ENCODED_PASSWORD@127.0.0.1:5432/institutional_memory`). |
| `TEST_DATABASE_URL` | Backend | Dedicated test PostgreSQL URL (`postgresql+psycopg://ime_user:URL_ENCODED_PASSWORD@127.0.0.1:5432/institutional_memory_test`). |
| `LOGIN_RATE_LIMIT_PEPPER` | Backend | Stable, high-entropy HMAC secret key used to hash normalized email login rate-limit buckets. **Required in production; never expose to frontend.** |
| `MAX_UPLOAD_SIZE_MB` | Backend | Maximum upload size in MB (`25`, valid range `1..500`). |
| `GEMINI_API_KEY` | Backend | Placeholder (`CHANGE_ME`) optional for live comparison; not exposed to browser. |
| `GEMINI_MODEL` | Backend | Default Gemini model identifier (`gemini-3.8-flash`) for live comparison. |
| `VITE_API_BASE_URL` | Frontend | Relative API prefix used by React (`HttpMemoryApi`) and proxied by Vite (`/api/v1`). |

### URL-Encode Your Database Password

Reserved URL characters in passwords (`@`, `:`, `/`, `#`, `?`, `%`, `&`, `+`, spaces) break SQLAlchemy/psycopg connection strings unless percent-encoded. Generate the encoded string safely without echoing your password:

```powershell
py -3.13 -c "import getpass,urllib.parse; print(urllib.parse.quote(getpass.getpass('Database password: '), safe=''))"
```

Paste that URL-encoded output into `.env`:

```env
DATABASE_URL=postgresql+psycopg://ime_user:URL_ENCODED_PASSWORD@127.0.0.1:5432/institutional_memory
TEST_DATABASE_URL=postgresql+psycopg://ime_user:URL_ENCODED_PASSWORD@127.0.0.1:5432/institutional_memory_test
```

### Generate `LOGIN_RATE_LIMIT_PEPPER`

Generate a fresh 64-hex-character secret for your local `.env`:

```powershell
py -3.13 -c "import secrets; print(secrets.token_hex(32))"
```

Keep this value stable in your local `.env` (rotating it changes HMAC rate-limit keys for any active throttling buckets in `login_rate_limits`).

### Secrets Policy

- **Never** commit `.env`, `.env.local`, or `.env.*` (`.env.example` holds placeholders only).
- **Never** share `.env` or personal passwords with teammates.
- **Never** commit database dumps (`*.dump`, `*.sql`, `*.bak`).
- **Never** commit session tokens, password hashes, or API keys.
- **Never** prefix backend secrets (`GEMINI_API_KEY`, `DATABASE_URL`, `LOGIN_RATE_LIMIT_PEPPER`) with `VITE_` — Vite injects all `VITE_*` keys into the browser bundle.

---

## Section G — Database Migration

From the **repository root**, apply Alembic migrations to `institutional_memory` (`DATABASE_URL`):

```powershell
backend\.venv\Scripts\alembic.exe -c backend/alembic.ini upgrade head
```

Note: This command migrates `institutional_memory` only. `institutional_memory_test` is migrated automatically when running `pytest`.

Confirm your database schema matches the SQLAlchemy ORM models cleanly:

```powershell
backend\.venv\Scripts\alembic.exe -c backend/alembic.ini check
```

Expected final line: `No new upgrade operations detected.`

---

## Section H — Import the Space Shuttle Case Study Dataset (Optional Sample Data)

For an empty workspace with your own documents, follow the [user guide](USER_GUIDE.md#start-with-your-own-workspace) and skip the sample import.

The repository ships curated source metadata (`data/source_registry/space_shuttle_sources.json`) and structured case-study records (`data/source_registry/space_shuttle_case_study.json`), plus ingestion scripts under `backend/scripts/`.

### First-Time Retrieval & Import Sequence

1. **Fetch official NASA public sources** (requires HTTPS network access to `www.nasa.gov`; writes files to gitignored `data/raw_sources/` and records SHA-256 checksums + UTC retrieval timestamps in `data/raw_sources/retrieval_receipts.json`):

```powershell
backend\.venv\Scripts\python.exe backend\scripts\fetch_sources.py
```

2. **Verify HTML & PDF text extraction** (optional verification step confirming `pypdf` and HTML extraction read all 5 local files cleanly):

```powershell
backend\.venv\Scripts\python.exe backend\scripts\extract_sources.py
```

3. **Import curated case-study records into PostgreSQL** (verifies a short string for each curated chunk against `data/raw_sources/`, then idempotently upserts `org-space-shuttle-case-study`, `5` sources, `14` source chunks, `23` entities, `27` relationships, `27` relationship evidence rows, `7` events, `27` event-entity links, `4` insights, and `10` insight evidence links):

```powershell
backend\.venv\Scripts\python.exe backend\scripts\import_case_study.py
```

*(Equivalent wrapper when invoked from `backend/`: `.\.venv\Scripts\python.exe -m app.seed`.)*

Notes on idempotency and data storage:
- Re-running `import_case_study.py` is idempotent and prevents duplicate records (and preserves any insight review statuses already marked in PostgreSQL).
- `data/raw_sources/` is a local gitignored cache used for retrieval & verification, **not** the runtime database. PostgreSQL (`institutional_memory`) is the sole runtime source of business data.

---

## Section I — Create an Owner Account

There is no public sign-up endpoint and no default username/password. Provision your own local owner account using the interactive CLI (`password` is read via `getpass`, requires **at least 12 characters**, and is hashed with **Argon2id**):

```powershell
Set-Location backend
.\.venv\Scripts\python.exe -m app.create_user --email teammate@example.com --name "Team Member" --org org-space-shuttle-case-study --role owner
Set-Location ..
```

Supported roles: `owner`, `admin`, `member`, `viewer` (`viewer` is read-only).

---

## Section J — Start the Application

Open **two separate PowerShell terminals** at the repository root.

### Terminal 1 — FastAPI Backend (`127.0.0.1:8000`)

```powershell
backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --reload --host 127.0.0.1 --port 8000
```

Quick checks:
- Liveness: `http://127.0.0.1:8000/api/v1/health`
- DB readiness: `http://127.0.0.1:8000/api/v1/health/ready`
- OpenAPI docs (non-production only): `http://127.0.0.1:8000/docs`

### Terminal 2 — Vite + React Frontend (`127.0.0.1:5173`)

```powershell
Set-Location frontend
npm run dev
```

Open **`http://127.0.0.1:5173`** in your browser:
- Vite proxies all `/api` requests from `http://127.0.0.1:5173` to `http://127.0.0.1:8000` (so cookies and `Origin` match cleanly on localhost).
- You will see the **Sign In** screen first (`GET /api/v1/auth/me` returns `401` before login).
- Sign in with the email and password you created in Section I. FastAPI sets the `HttpOnly` `ime_session` cookie and returns the in-memory `csrfToken` for `PATCH` / `POST` / `DELETE` actions.
- Open **Documents** and upload a text-based PDF, UTF-8 TXT, or UTF-8 CSV to check your setup. The original and passages are saved in PostgreSQL.

---

## Section K — Running Tests & Checks

Database test setup and cleanup use **`institutional_memory_test`** (`TEST_DATABASE_URL`). One case-study check also reads the seeded database configured in `DATABASE_URL`.

```powershell
# 1. Backend integration & unit tests (from repository root)
backend\.venv\Scripts\python.exe -m pytest -v

# 2. Verify Alembic models match migrations (against institutional_memory)
backend\.venv\Scripts\alembic.exe -c backend/alembic.ini check

# 3. Frontend typecheck, unit/SSR tests, and production bundle
Set-Location frontend
npm run typecheck
npm test
npm run build
Set-Location ..
```

---

## Section L — Architecture & Codebase Map

| Area | Repository Path |
| :--- | :--- |
| **API v1 Router & Endpoints** | `backend/app/api/v1/router.py`, `auth.py`, `organization.py`, `overview.py`, `graph.py`, `sources.py`, `timeline.py`, `insights.py`, `memory.py`, `health.py` |
| **Authentication & Session Security** | `backend/app/services/auth_service.py`, `backend/app/core/security.py`, `backend/app/api/deps.py` |
| **SQLAlchemy ORM Models** | `backend/app/models/` (`organization.py`, `source.py`, `entity.py`, `relationship.py`, `event.py`, `memory_insight.py`, `association.py`, `auth.py`) |
| **Alembic Migrations** | `backend/alembic/env.py`, `backend/alembic/versions/` |
| **Repository / Data Access** | `backend/app/services/memory_repository.py` |
| **Pydantic CamelCase Schemas** | `backend/app/schemas/` (`base.py`, `auth.py`, `memory.py`) |
| **Frontend API Client & Auth** | `frontend/src/services/api/` (`apiClient.ts`, `authApi.ts`, `authController.ts`, `httpMemoryApi.ts`, `memoryApiFactory.ts`) |
| **Frontend Auth State** | `frontend/src/context/AuthContext.tsx` |
| **Cytoscape Knowledge Graph** | `frontend/src/components/graph/KnowledgeGraphCanvas.tsx`, `frontend/src/components/graph/EntityInspector.tsx`, `frontend/src/pages/KnowledgeGraphPage.tsx` |
| **Source Ingestion Scripts** | `backend/scripts/fetch_sources.py`, `extract_sources.py`, `import_case_study.py` |
| **Dataset Registry & Provenance** | `data/source_registry/space_shuttle_sources.json`, `data/source_registry/space_shuttle_case_study.json` |

### How Evidence & Provenance Connect

1. **`Source` (`sources`):** Represents a primary public document with `source_url`, `publisher`, `publication_date`, `citation_text`, `checksum_sha256`, and `retrieved_at`.
2. **`SourceChunk` (`source_chunks`):** Stores text extracted from uploads or curated passages from the sample case. Page and section fields describe the source location. The case import checks selected strings, which does not establish that a full curated passage is verbatim.
3. **Evidence Links (`relationship_evidence`, `insight_evidence`):** Reference `source_id` + `source_chunk_id` directly by foreign key without duplicating text, tagged with `evidence_classification` (`documented_fact`, `investigation_finding`, `formal_recommendation`, `documented_implementation`, `analyst_synthesis`, `unknown`).
4. **Insights (`memory_insights`):** Always stored with `evidence_classification = 'analyst_synthesis'` to distinguish analyst-curated syntheses from primary historical facts, with confidence kept `NULL` unless formally established.

---

## Section M — Troubleshooting

| Symptom | Cause & Resolution |
| :--- | :--- |
| **PostgreSQL connection refused** | Confirm PostgreSQL 17 service (`postgresql-x64-17`) is running (`Get-Service postgresql*`), listening on `127.0.0.1:5432`, and matches your `.env` host/port. |
| **Password authentication failed for `ime_user`** | Re-set the password interactively via `psql -U postgres` -> `\password ime_user`, update `.env`, and restart FastAPI. |
| **Connection error despite correct password** | Password contains reserved URL characters (`@`, `#`, `:`, `/`, `%`, etc.). Re-run the Section F `urllib.parse.quote(...)` helper and use the encoded string in `DATABASE_URL` and `TEST_DATABASE_URL`. |
| **Database does not exist (`institutional_memory` or `_test`)** | Connect as `postgres` and create both databases with `OWNER ime_user;` (Section E). |
| **Permission denied for schema `public` / table errors** | Verify `institutional_memory` and `institutional_memory_test` are owned by `ime_user` (`CREATE DATABASE ... OWNER ime_user;`). If created under `postgres`, run `ALTER DATABASE institutional_memory OWNER TO ime_user;` as `postgres`. |
| **Alembic migration failure** | Check `DATABASE_URL` in root `.env`, confirm PostgreSQL is up, and run `backend\.venv\Scripts\alembic.exe -c backend/alembic.ini upgrade head` from the repository root. |
| **`ModuleNotFoundError` / missing Python package** | Run commands explicitly with `backend\.venv\Scripts\python.exe` and re-install via `backend\.venv\Scripts\python.exe -m pip install -e ".[dev]"`. |
| **Frontend `npm` / Vite dependency errors** | Verify Node `v24+`, delete `frontend/node_modules`, and run `npm ci` inside `frontend/`. |
| **Port `5173` already occupied (`strictPort: true`)** | Stop the existing Vite/Node process listening on `5173` (`Get-NetTCPConnection -LocalPort 5173`) before running `npm run dev`. |
| **Port `8000` already occupied** | Stop the existing `uvicorn`/Python process on `8000` (`Get-NetTCPConnection -LocalPort 8000`) before starting FastAPI. |
| **NASA source download failure (`fetch_sources.py`)** | Ensure outbound HTTPS access to `www.nasa.gov` is available without proxy interference and retry `fetch_sources.py`. Do not manually edit `retrieval_receipts.json`. |
| **Empty workspace after login** | `institutional_memory` has zero imported case-study records. Run Sections G and H (`alembic upgrade head`, `fetch_sources.py`, `import_case_study.py`). Note: the app has **no mock mode**; an empty database intentionally renders empty states. |
| **Login returns `401` or `429`** | Check you provisioned an account with `python -m app.create_user` against `org-space-shuttle-case-study`. Five consecutive failures lock that email for 15 minutes (`LOGIN_RATE_LIMIT_WINDOW_MINUTES`). |
| **`403 Forbidden` Origin / CSRF error** | Open the UI at `http://127.0.0.1:5173` (or `http://localhost:5173`), matching `APP_PUBLIC_ORIGIN` / `CORS_ORIGINS` in `.env`, and avoid opening raw backend `:8000` routes directly from browser tabs. |
| **UI shows `API Connection Error`** | FastAPI is unreachable or stopped. Start Terminal 1 (`uvicorn` on `127.0.0.1:8000`), verify `http://127.0.0.1:8000/api/v1/health/ready`, and click **Retry Connection** (the UI never falls back to client mock data). |
