# Database migrations and first account

[Database setup](DATABASE_SETUP.md) · [Runbook](TEAM_SETUP.md) · [OPS-01](requirements.md#8-ops-01--local-setup-and-verification)

## Apply or verify migrations

Set `DATABASE_URL` before running these commands. Alembic uses that database. Run `upgrade head` on first setup and after pulling changes that add migrations. Run `current` to see the applied revision and `check` to compare the database schema with the models.

```bash
# Linux
backend/.venv/bin/python -m alembic -c backend/alembic.ini upgrade head
backend/.venv/bin/python -m alembic -c backend/alembic.ini current
backend/.venv/bin/python -m alembic -c backend/alembic.ini check
```

```powershell
# Windows PowerShell
.\backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini upgrade head
.\backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini current
.\backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini check
```

If migration fails, check the connection and selected database before retrying. For a new development database, provision its first workspace after the upgrade succeeds.

## Provision the first workspace and owner

These commands show a completed example. The slug `dispatch` produces `org-dispatch`. If you use `--slug operations`, pass `--org org-operations` to the next command. Replace `owner@example.com` with the account email that will sign in. The account command prompts for a password and confirmation.

```bash
# Linux
backend/.venv/bin/python -m app.create_workspace --name "Dispatch" --slug dispatch
backend/.venv/bin/python -m app.create_user --org org-dispatch --role owner --email owner@example.com --name "Dispatch Owner"
```

```powershell
# Windows PowerShell
.\backend\.venv\Scripts\python.exe -m app.create_workspace --name "Dispatch" --slug dispatch
.\backend\.venv\Scripts\python.exe -m app.create_user --org org-dispatch --role owner --email owner@example.com --name "Dispatch Owner"
```

## Provision a new teammate

This example gives a new account viewer access to Dispatch.

```bash
# Linux
backend/.venv/bin/python -m app.create_user --org org-dispatch --role viewer --email teammate@example.com --name "Dispatch Teammate"
```

```powershell
# Windows PowerShell
.\backend\.venv\Scripts\python.exe -m app.create_user --org org-dispatch --role viewer --email teammate@example.com --name "Dispatch Teammate"
```

For an existing account, grant access in [Workspace settings](USER_GUIDE.md#2-manage-access--w01). Return to the [runbook](TEAM_SETUP.md#3-run-the-backend) to start the app.
