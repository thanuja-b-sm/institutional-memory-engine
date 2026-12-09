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

## Evidence storage and upgrade

Laptop installations use `EVIDENCE_STORAGE=local` and default to the ignored `data/evidence` directory. Use an absolute `EVIDENCE_DIRECTORY` for a dedicated private volume. The service account needs read and write access. Use a filesystem that supports atomic hard links, such as ext4 or NTFS, and restrict the directory to the service account using the operating system's file permissions.

Hosted installations use `EVIDENCE_STORAGE=s3` and `EVIDENCE_S3_BUCKET`. Enable bucket public-access blocking and encryption. Use AWS workload credentials and restrict the application to PutObject and GetObject on the bucket's `sha256/` prefix. Give list and delete rights to the maintenance identity only. Use one backend and one bucket or directory per database. Set the proxy request limit above the effective maximum file plus 64 KB of multipart overhead and allow at least 180 seconds for the upstream response.

An older `MAX_UPLOAD_SIZE_MB` value above 50 must be lowered before startup. Deployments can keep a smaller configured cap.

For an upgrade from database-backed originals:

1. Stop writers and back up PostgreSQL before running the schema upgrade. Apply the migration and configure the private storage backend.
2. Using the installed app Python, run `python -m app.evidence_maintenance migrate`. The command verifies each legacy checksum and the uploaded bytes, preserves source and passage IDs, and can be rerun after interruption.
3. Verify that existing citations open and original downloads match. Take a coordinated backup of the upgraded database and the private directory or bucket objects. Record which checkpoint goes with each copy.
4. After verifying the backup, run `python -m app.evidence_maintenance migrate --drop-verified-copies` to remove the copied legacy bytes from PostgreSQL. The command verifies each object again before removing its old copy.

For rollback after private objects have been registered, restore the matching database and storage backups in isolation and test a download before reopening the app. A schema downgrade cannot copy private originals back into PostgreSQL.

Run `python -m app.evidence_maintenance orphans` to report unreferenced objects older than 24 hours. Use `--delete` only after reviewing the backup and storage configuration. Run maintenance against the same database and storage backend used by the app.

Stop application writers and back up PostgreSQL before applying the EV-02 migration. It adds workspace ownership to finding citations and preserves existing passage IDs. If the upgrade reports an inconsistent `insight_evidence.id`, investigate that link against its finding, source, and passage before retrying. The failed migration rolls back. Citation links depend on retaining the passage rows from older extraction revisions.

## Local retrieval index

Provision [pgvector](DATABASE_SETUP.md#enable-the-vector-extension) in each database before applying the retrieval migration. The migration creates a derived table keyed to immutable passage IDs. It does not regenerate source text or update citation links.

Run the [index worker](TEAM_SETUP.md#optional-local-semantic-retrieval) to populate the index using the pinned encoder. Restarting the worker resumes from missing passages. For rollback, switch to the keyword profile and stop the index worker before rolling back the vector-table migration. Keep the database extension installed if other tables or applications use it.


## Decision lifecycle and Ask Memory

Revision `2142ac5db331` adds decision lifecycle fields, archive events, and short-lived Ask Memory approvals. Existing decisions and review history retain their approved version IDs and citations. Optional decision metadata stays in version snapshots and reads as unset for existing records. Gemini for Ask Memory starts disabled in every workspace. The migration rebuilds the approved decision search vector and its index, so allow a maintenance window on large workspaces.

Back up the database before upgrading. Once expire or revoke outcomes or archive events have been recorded, use the pre-upgrade backup if a rollback to the baseline schema is needed. The downgrade refuses to discard that history.
