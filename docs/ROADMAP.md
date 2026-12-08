# Product roadmap

| ID | Work item | Owner | Status | Requirements | Completion check | Issue / PR |
| --- | --- | --- | --- | --- | --- | --- |
| [B01](#b01--clean-repository-baseline) | Clean repository baseline | Backend | Done | [OPS-01](requirements.md#8-ops-01--local-setup-and-verification) | Clean install, fresh migration, and upload-to-finding workflow pass. | — |
| [W01](#w01--workspace-management) | Workspace management | Backend | Done | [WS-01](requirements.md#1-ws-01--workspace-access), [OPS-01](requirements.md#8-ops-01--local-setup-and-verification) | An owner manages a teammate's access and workspace isolation tests pass. | [PR #4](https://github.com/thanuja-b-sm/institutional-memory-engine/pull/4) |
| [E01](#e01--evidence-intake-and-citation-navigation) | Evidence intake and citation navigation | Evidence | Planned | [EV-01](requirements.md#2-ev-01--evidence-intake), [EV-02](requirements.md#3-ev-02--verifiable-citations), [OPS-01](requirements.md#8-ops-01--local-setup-and-verification) | Fresh PDF, TXT, CSV, and pasted notes each open at the intended passage and provide original access. | — |
| [D01](#d01--decisions-incidents-and-review-history) | Decisions, incidents, and review history | Backend | Planned | [MEM-01](requirements.md#4-mem-01--record-capture-and-matching), [DEC-01](requirements.md#6-dec-01--decision-review), [AUD-01](requirements.md#7-aud-01--version-and-review-history), [OPS-01](requirements.md#8-ops-01--local-setup-and-verification) | A reviewer revises a decision from an incident and can reopen both versions and their evidence. | — |
| [R01](#r01--matching-and-gemini-review) | Matching and Gemini review | Evidence | Planned | [MEM-01](requirements.md#4-mem-01--record-capture-and-matching), [RAG-01](requirements.md#5-rag-01--grounded-review-assistance), [OPS-01](requirements.md#8-ops-01--local-setup-and-verification) | Held-out queries retrieve the expected passages. Missing evidence and provider failure have usable outcomes. | — |
| [V01](#v01--demo-rehearsal) | Demo rehearsal | Product | Planned | [WS-01](requirements.md#1-ws-01--workspace-access), [EV-01](requirements.md#2-ev-01--evidence-intake), [EV-02](requirements.md#3-ev-02--verifiable-citations), [MEM-01](requirements.md#4-mem-01--record-capture-and-matching), [RAG-01](requirements.md#5-rag-01--grounded-review-assistance), [DEC-01](requirements.md#6-dec-01--decision-review), [AUD-01](requirements.md#7-aud-01--version-and-review-history), [OPS-01](requirements.md#8-ops-01--local-setup-and-verification) | A second laptop runs the full review flow from the setup guide. | — |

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

### E01 — Evidence intake and citation navigation

Planned. Acceptance checks are listed above.

### D01 — Decisions, incidents, and review history

Planned. Acceptance checks are listed above.

### R01 — Matching and Gemini review

Planned. Acceptance checks are listed above.

### V01 — Demo rehearsal

Planned. Acceptance checks are listed above.
