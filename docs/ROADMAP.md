# Product roadmap

| ID | Work item | Owner | Status | Requirements | Completion check | Issue / PR |
| --- | --- | --- | --- | --- | --- | --- |
| B01 | Clean repository baseline | Backend | Done | OPS-01 | Clean install, fresh migration, and upload-to-finding workflow pass. | — |
| W01 | Workspace management | Backend | Done | WS-01, OPS-01 | An owner manages a teammate's access and workspace isolation tests pass. | — |
| E01 | Evidence intake and citation navigation | Evidence | Planned | EV-01, EV-02, OPS-01 | Fresh PDF, TXT, CSV, and pasted notes each open at the intended passage and provide original access. | — |
| D01 | Decisions, incidents, and review history | Backend | Planned | MEM-01, DEC-01, AUD-01, OPS-01 | A reviewer revises a decision from an incident and can reopen both versions and their evidence. | — |
| R01 | Matching and Gemini review | Evidence | Planned | MEM-01, RAG-01, OPS-01 | Held-out queries retrieve the expected passages. Missing evidence and provider failure have usable outcomes. | — |
| V01 | Demo rehearsal | Product | Planned | WS-01, EV-01, EV-02, MEM-01, RAG-01, DEC-01, AUD-01, OPS-01 | A second laptop runs the full review flow from the setup guide. | — |

Requirements are defined in [Product requirements](requirements.md).

Assign a teammate to each owner role before work begins. Move items through **Planned → In progress → In review → Done** in dependency order. Add the issue or PR link and the verification result before marking an item done.

## Verification

### B01 — Clean repository baseline

- Commit `657c917`. A clean Python 3.13 install passed `pip check`. The Node 24 install used the checked-in npm lockfile.
- A disposable PostgreSQL 17 database migrated from empty to head, and `alembic check` reported no pending schema changes. Plain Uvicorn started with `--reload`.
- **36 backend tests passed**, including workspace isolation, search and citation access, and retired route checks. Starlette emitted one deprecation warning for `httpx` in its test client.
- **10 frontend tests passed**. Typecheck and production build passed.
- A browser smoke test confirmed sign-in, an empty workspace, file upload, original download, passage search, and saving and reopening a cited finding. The citation and original remained accessible after archiving the document.


### W01 — Workspace management

- PostgreSQL 17 integration verification covered workspace rename, scoped member operations, duplicate grants, and continued enforcement against an already signed-in teammate after role changes and removal. The full backend suite passed 37 tests.
- The browser workflow covered settings navigation, rename persistence on refresh, adding a viewer, changing the role, and removing access. Frontend typecheck, build, and all 10 frontend tests passed.
