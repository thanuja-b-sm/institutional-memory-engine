# Database setup

[Runbook](TEAM_SETUP.md) · [OPS-01](requirements.md#8-ops-01--local-setup-and-verification)

## Create the local databases

Start PostgreSQL 17 and open an administrator session.

- Linux with a local `postgres` system account: `sudo -u postgres psql`
- Windows PowerShell with PostgreSQL tools on PATH: `psql -h 127.0.0.1 -U postgres -d postgres`. Use the installer’s SQL Shell if `psql` is unavailable on PATH.

Run in `psql`:

```sql
CREATE ROLE ime_user LOGIN;
\password ime_user
CREATE DATABASE institutional_memory OWNER ime_user;
CREATE DATABASE institutional_memory_test OWNER ime_user;
\q
```

If these already exist, use their existing values. Keep the test database separate and end its name with `_test`.

## Configure the app connection

Copy the template once. Keep an existing `.env` and update its values in place.

```bash
# Linux
cp .env.example .env
```

```powershell
# Windows PowerShell
Copy-Item .env.example .env
```

Replace `URL_ENCODED_PASSWORD` in both URLs with the URL-encoded password for `ime_user`. For example, if your password contains `@` and reads `Local@Example42`, the completed lines look like this. Use your own password.

```dotenv
DATABASE_URL=postgresql+psycopg://ime_user:Local%40Example42@127.0.0.1:5432/institutional_memory
TEST_DATABASE_URL=postgresql+psycopg://ime_user:Local%40Example42@127.0.0.1:5432/institutional_memory_test
```

Generate a secret and replace the entire value of `LOGIN_RATE_LIMIT_PEPPER` with the output. For example, if the command prints a 64-character hex string, paste that string directly after `LOGIN_RATE_LIMIT_PEPPER=`. Keep `.env` local.

```bash
# Linux
backend/.venv/bin/python -c "import secrets; print(secrets.token_hex(32))"
```

```powershell
# Windows PowerShell
.\backend\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_hex(32))"
```

Verify the connection with `psql -h 127.0.0.1 -p 5432 -U ime_user -d institutional_memory`. Enter the original password at the prompt. Then [apply migrations](DATABASE_MIGRATIONS.md).

## Enable the vector extension

Install the pgvector extension package matching the PostgreSQL server major version. For the PostgreSQL 18 server used by this project on Linux, the Debian/Ubuntu package is `postgresql-18-pgvector`; use `postgresql-<major>-pgvector` for another server version. On managed PostgreSQL, enable the extension using your provider's database administration controls. Then connect as the database administrator to **each** application and test database and run:

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

Apply Alembic migrations after enabling the extension. The application login role does not need database administrator privileges.
