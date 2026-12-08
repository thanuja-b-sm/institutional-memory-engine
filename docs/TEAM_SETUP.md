# Team setup

Use Python 3.13, Node 24 with npm, and PostgreSQL 17. Run the commands from the repository root unless a step says otherwise.

## Install dependencies

On Linux or macOS:

```bash
python3.13 -m venv backend/.venv
source backend/.venv/bin/activate
python -m pip install -c backend/constraints.txt -e '.[dev]'
npm --prefix frontend ci
cp .env.example .env
```

On Windows with PowerShell:

```powershell
py -3.13 -m venv backend/.venv
.\backend\.venv\Scripts\Activate.ps1
python -m pip install -c backend/constraints.txt -e ".[dev]"
npm --prefix frontend ci
Copy-Item .env.example .env
```

Reuse the local `.env` if it is already configured. When opening a new shell, activate the same virtual environment before running Python commands.

## Set up PostgreSQL

Start PostgreSQL. As a database administrator, open `psql` and create a local app role and separate databases for development and tests.

```sql
CREATE ROLE ime_user LOGIN;
\password ime_user
CREATE DATABASE institutional_memory OWNER ime_user;
CREATE DATABASE institutional_memory_test OWNER ime_user;
```

Set `DATABASE_URL` and `TEST_DATABASE_URL` in the root `.env`, using the database names above and URL-encoding reserved characters in the password. The test database name must end with `_test`. The integration fixtures clear tables in that database.

Generate a local authentication secret with `python -c "import secrets; print(secrets.token_hex(32))"` and put the value in `LOGIN_RATE_LIMIT_PEPPER`. Keep the backend settings in `.env` and use the `VITE_` prefix only for public frontend settings.

## Initialize an empty workspace

```sh
alembic -c backend/alembic.ini upgrade head
python -m app.create_workspace --name "Operations" --slug operations
python -m app.create_user --org org-operations --role owner --email owner@example.com --name "Workspace Owner"
```

The user command prompts for a password and confirmation. Use the workspace ID printed by the first command if you choose a different slug. For an existing workspace, use its existing ID and sign-in details.

## Start the app

In the first terminal, run the backend from the repository root with the virtual environment active.

```sh
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

In the second terminal, start the frontend.

```sh
npm --prefix frontend run dev
```

Sign in at `http://127.0.0.1:5173`. If the app cannot connect, open `http://127.0.0.1:8000/api/v1/health/ready` and check the backend output and database configuration.

## Verify changes

```sh
python -m pip check
alembic -c backend/alembic.ini check
python -m pytest -q
npm --prefix frontend run typecheck
npm --prefix frontend test
npm --prefix frontend run build
```

After migrations, confirm the new workspace has no documents or findings. Upload a local text file, search for a term it contains, and save a finding with the matching passage. Reload the finding and open the citation.
