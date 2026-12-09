# Local project runbook

Applies to [B01](ROADMAP.md#b01--clean-repository-baseline) and [OPS-01](requirements.md#8-ops-01--local-setup-and-verification). Use Python 3.13, Node 24 with npm, and PostgreSQL 17. Open a terminal in the repository root before each task.

## 1. Install dependencies

**Linux**

```bash
python3.13 -m venv backend/.venv
backend/.venv/bin/python -m pip install -c backend/constraints.txt -e '.[dev]'
npm --prefix frontend ci
```

**Windows PowerShell**

```powershell
py -3.13 -m venv backend/.venv
.\backend\.venv\Scripts\python.exe -m pip install -c backend/constraints.txt -e ".[dev]"
npm --prefix frontend ci
```

## 2. Prepare the database and first account

For the shared practice case, follow [Weligama exercise setup](DEMO_EXERCISE.md#set-up-or-reset-the-exercise) and then continue to step 3 below. For an empty workspace, use the steps here.

1. [Create the databases and configure the connection](DATABASE_SETUP.md).
2. [Apply migrations and provision an owner](DATABASE_MIGRATIONS.md).
3. Use the default private evidence directory for a laptop, or configure [hosted S3 storage](DATABASE_MIGRATIONS.md#evidence-storage-and-upgrade).

## 3. Run the backend

**Linux**

```bash
backend/.venv/bin/python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

**Windows PowerShell**

```powershell
.\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Keep the terminal open. Check [backend readiness](http://127.0.0.1:8000/api/v1/health/ready). A `503` means you should check PostgreSQL and the values in the root `.env`.

## 4. Run the frontend

In a second terminal, on either OS:

```sh
npm --prefix frontend run dev
```

Open [the app](http://127.0.0.1:5173) and sign in with the account you provisioned. Follow the [end-to-end user guide](USER_GUIDE.md).

## 5. Run checks

Run the backend tests only after setting `TEST_DATABASE_URL` to a disposable database ending in `_test`. The test fixtures clear its tables.

```bash
# Linux
backend/.venv/bin/python -m pytest -q
```

```powershell
# Windows PowerShell
.\backend\.venv\Scripts\python.exe -m pytest -q
```

On either OS:

```sh
npm --prefix frontend run typecheck
npm --prefix frontend test
npm --prefix frontend run build
```

Verify intake in the browser with [the EV-01 plan](plans/02-evidence-intake.md). Use representative files near the effective limits in Documents when validating an installation.

## Optional local semantic retrieval

The default keyword profile requires no model cache. To run hybrid retrieval, install the `retrieval` extra with the existing constraints, prepare models, and start the index worker from the repository root.

```bash
backend/.venv/bin/python -m pip install -c backend/constraints.txt -e '.[dev,retrieval]'
backend/.venv/bin/python -m app.retrieval_index prepare
backend/.venv/bin/python -m app.retrieval_index index --watch
```

Set `RETRIEVAL_PROFILE=hybrid` in the backend environment and restart the app. The worker picks up existing and new passages. Omit `--watch` for a one-time backfill. The model cache stays local and can be moved with `RETRIEVAL_MODEL_CACHE`. For the cross-encoder candidate, prepare with `--rerank` and set `RETRIEVAL_PROFILE=rerank`.

To reproduce the English benchmark, set `TEST_DATABASE_URL` to a disposable migrated database. From `backend`, run `.venv/bin/python -m benchmarks.retrieval` (Windows PowerShell uses `.\.venv\Scripts\python.exe`). The benchmark reports held-out Recall@8, nDCG@8, exact-identifier hits, results on no-evidence queries, and warmed p95 latency across all three profiles.

## Optional Gemini comparison and Ask Memory

For direct Google Gemini, set `GEMINI_API_KEY` in the server environment or ignored root `.env`; `GEMINI_MODEL` defaults to `gemini-3.8-flash`. To use OpenRouter, create a key at [OpenRouter API Keys](https://openrouter.ai/keys) and set `LLM_PROVIDER=openrouter`, `OPENROUTER_API_KEY`, and optionally `OPENROUTER_MODEL` (defaults to `google/gemma-4-26b-a4b-it:free`). Check OpenRouter's current model catalog and pricing because model availability, pricing, and free-tier limits can change. Optionally set `OPENROUTER_FALLBACK_MODELS` to a comma-separated list of backup model IDs; each configured fallback may be billed at its own rate. Restart FastAPI after changing server settings. Document summaries and finding drafts use these server settings automatically when each new source is uploaded; source text is sent to that provider without a separate workspace approval step. Ask Memory and decision comparison retain their existing workspace approval flows.

To check the integration, create a disposable workspace with synthetic notes. Approve a synthetic decision, open a review, and select a passage in **Compare with Gemini**. Confirm the preview contains the intended decision fields and excerpts. Send the comparison, check that its citations open the corresponding passages, and disable Gemini in that workspace when the check is finished.


Ask Memory has its own workspace switch in **Workspace settings → Gemini for Ask Memory**. Leave it disabled until the workspace is approved to send questions and excerpts from documents, approved decisions, and incident records. The Gemini API key and model configuration are shared between the two features. Each preview shows the outgoing content and can be sent once. Use synthetic records for setup verification.

Local Ask Memory works with the default keyword profile and an empty model cache. For a smoke check, add a note, approve a decision, and log an incident with a shared distinctive term. Search for it, open a decision citation, then revise the record and reopen the first version using its original link.
