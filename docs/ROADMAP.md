# Product roadmap

| ID | Work item | Owner | Status | Requirements | Completion check | Issue / PR |
| --- | --- | --- | --- | --- | --- | --- |
| [B01](#b01--clean-repository-baseline) | Clean repository baseline | Backend | Done | [OPS-01](requirements.md#14-non-functional-requirements) | Clean install, fresh migration, and upload-to-finding workflow pass. | — |
| [W01](#w01--workspace-management) | Workspace management | Backend | Done | [WS-01](requirements.md#14-non-functional-requirements), [OPS-01](requirements.md#14-non-functional-requirements) | An owner manages a teammate's access and workspace isolation tests pass. | [PR #4](https://github.com/thanuja-b-sm/institutional-memory-engine/pull/4) |
| [EV-01](#ev-01--evidence-library-and-intake) | Evidence library and intake | Evidence | In review | [EV-01](requirements.md#84-investigate-an-operational-issue), [OPS-01](requirements.md#14-non-functional-requirements) | Files and notes resolve to searchable sources with available originals and actionable intake results. | [Issue #5](https://github.com/thanuja-b-sm/institutional-memory-engine/issues/5) · [PR #6](https://github.com/thanuja-b-sm/institutional-memory-engine/pull/6) |
| [E01](#e01--evidence-intake-and-citation-navigation) | Citation navigation follow-up | Evidence | In review | [EV-02](requirements.md#6-decision-record-requirements) | Citations open the intended passage and provide original access. | — |
| [D01](#d01--decisions-incidents-and-review-history) | Decisions, incidents, and review history | Backend | In review | [MEM-01](requirements.md#84-investigate-an-operational-issue), [DEC-01](requirements.md#83-review-a-decision), [AUD-01](requirements.md#7-decision-lifecycle), [OPS-01](requirements.md#14-non-functional-requirements) | A reviewer revises a decision from an incident and can reopen both versions and their evidence. | [PR #8](https://github.com/thanuja-b-sm/institutional-memory-engine/pull/8) |
| [R01](#r01--matching-and-gemini-review) | Matching and Gemini review | Evidence | In review | [MEM-01](requirements.md#84-investigate-an-operational-issue), [RAG-01](requirements.md#10-intelligence-requirements), [OPS-01](requirements.md#14-non-functional-requirements) | Held-out queries retrieve the expected passages. Missing evidence and provider failure have usable outcomes. | [PR #9](https://github.com/thanuja-b-sm/institutional-memory-engine/pull/9) · [PR #10](https://github.com/thanuja-b-sm/institutional-memory-engine/pull/10) |
| [A01](#a01--ask-memory-and-decision-continuity) | Ask Memory and Decision Continuity closeout | Product | In review | [Ask Memory](requirements.md#12-ask-memory), [MVP](requirements.md#11-mvp-scope) | Search evidence, verify a versioned citation, and record a human review outcome. | [PR #11](https://github.com/thanuja-b-sm/institutional-memory-engine/pull/11) |
| [AI01](plans/04-ai-document-findings.md) | AI document summaries and finding drafts | Evidence | In progress | [RAG-01](requirements.md#10-intelligence-requirements), [EV-01](requirements.md#84-investigate-an-operational-issue) | New sources receive cited AI drafts; users approve saved findings from document detail. | — |
| [UX01](#ux01--workspace-consistency-and-retrieval) | Workspace consistency and retrieval | Product | In review | [UI and UX rulebook](UI_UX_RULEBOOK.md) | Navigate stable page layouts, act from Overview, and verify evidence from one lookup. | [PR #11](https://github.com/thanuja-b-sm/institutional-memory-engine/pull/11) |
| [V01](#v01--demo-rehearsal) | Demo rehearsal | Product | Planned | [WS-01](requirements.md#14-non-functional-requirements), [EV-01](requirements.md#84-investigate-an-operational-issue), [EV-02](requirements.md#6-decision-record-requirements), [MEM-01](requirements.md#84-investigate-an-operational-issue), [RAG-01](requirements.md#10-intelligence-requirements), [DEC-01](requirements.md#83-review-a-decision), [AUD-01](requirements.md#7-decision-lifecycle), [OPS-01](requirements.md#14-non-functional-requirements) | A second laptop runs the full review flow from the setup guide. | — |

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

### EV-01 — Evidence library and intake

[Implementation plan](plans/02-evidence-intake.md) · [UI and UX rulebook](UI_UX_RULEBOOK.md) · [User walkthrough](USER_GUIDE.md#3-add-and-find-evidence--ev-01)

- Fresh PostgreSQL 17 migration and Alembic schema check passed.
- Documents uses the shared workspace theme. Intake and source detail share a centered frame.
- Desktop and mobile Chrome smoke covered keyboard entry, a mixed five-file queue, a selective retry, byte-exact original download, scoped search, a typed note, and archive filtering.
- 45 backend tests and 10 frontend tests passed. Typecheck and the production build passed.
- Local near-limit checks accepted a 48.7 MB, 975-page PDF, a 9.8 MB TXT, roughly 19 MB each of CSV and TSV, and a 255 KB note.
- The S3 adapter is covered using botocore response stubs.

### E01 — Evidence intake and citation navigation

The baseline contains passage locators and original access. Decision and incident links from Ask Memory extend this verification path.

### D01 — Decisions, incidents, and review history

The manual workflow runs from an incident through matching, citation verification, and a reasoned outcome. The [user guide](USER_GUIDE.md#5-log-incidents-and-review-decisions) covers the workflow. PostgreSQL integration checks cover concurrent outcomes, rejected edits, workspace isolation, and archived citations.

### R01 — Matching and Gemini review

The first CPU benchmark used a synthetic English corpus with source-disjoint development and held-out sets. Each split has five answerable queries and one no-evidence query. The held-out results on an Intel Core i3-1005G1 were:

| Profile | Recall@8 | nDCG@8 | Exact identifier at rank 1 | No-evidence false positives | Warm p95 |
| --- | --- | --- | --- | --- | --- |
| Keyword | 0.80 | 0.80 | 1/1 | 0/1 | 2.6 ms |
| Hybrid | 0.80 | 0.80 | 1/1 | 0/1 | 17.3 ms |
| Hybrid with reranking | 0.80 | 0.80 | 1/1 | 0/1 | 739.8 ms |

Keyword stays the default because the semantic profiles tied it on held-out relevance. The [setup guide](TEAM_SETUP.md#optional-local-semantic-retrieval) covers optional semantic retrieval and benchmark reproduction.

Gemini preview, one-use dispatch, citation validation, and provider failure handling passed automated checks. Live generation is pending a project that permits generation. Google accepted the key for model lookup and returned a billing-required response for generation. A later synthetic Ask Memory request received the same billing-required response.

### A01 — Ask Memory and Decision Continuity

- Added lifecycle and archive actions, explorer filters, and stable links to approved versions.
- Ask Memory searches approved decision versions, incidents, and eligible passages locally. Its Gemini path requires separate workspace approval and an explicit send for each preview.
- Fresh PostgreSQL 18 migration and schema check passed. Upgrading a populated baseline preserved the approved version and review history.
- 60 backend tests and 12 frontend tests passed. Frontend typecheck, production build, and Python dependency checks passed.
- Desktop and mobile Chrome covered intake, approval, a revised decision, the original version citation, keyboard return focus, and recovery when a second session tried to save a stale draft.
- The [user guide](USER_GUIDE.md#9-ask-memory) and [setup guide](TEAM_SETUP.md#optional-gemini-comparison-and-ask-memory) cover the new paths.

### UX01 — Workspace consistency and retrieval

- Unified the shared page frame and controls, added the Overview attention queue, and brought Ask Memory and document Search onto a shared composer and source picker.
- Fixed an Overview render failure after sign-in when imported findings carry nonstandard date labels. Rechecked authenticated local retrieval against FastAPI and PostgreSQL.
- Aligned the desktop Decisions register with Documents and centered the shared Ask Memory and Search layout.
- See the [implementation plan](plans/03-workspace-ui-consistency.md) for decisions, acceptance checks, and verification.

### V01 — Demo rehearsal

Planned. Acceptance checks are listed above.
