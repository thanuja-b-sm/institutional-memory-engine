# EV-01 — Evidence library, intake, and retrieval foundation

[Requirements](../requirements.md#2-ev-01--evidence-intake) · [Roadmap](../ROADMAP.md#ev-01--evidence-library-and-intake) · [GitHub issue #5](https://github.com/thanuja-b-sm/institutional-memory-engine/issues/5) · [PR #6](https://github.com/thanuja-b-sm/institutional-memory-engine/pull/6)

## Tasks and design

Replace Documents with a searchable library, a focused source detail, and a two-mode intake view. Support a five-file queue and titled notes. Show the effective limits before submission and a recovery action for each rejected item. Show search and original-download actions on source detail. Use the [UI and UX rulebook](../UI_UX_RULEBOOK.md) for component, focus, accessibility, spacing, and copy decisions.

## Implementation

Use private filesystem storage on laptops and AWS S3 on hosted deployments. Stage, hash, validate, and extract each input. Serialize final publication by workspace and checksum. Publish or verify the immutable object and commit artifact metadata, source, extraction revision, and typed passages together. Use exact-byte identity and retain the first successful source's metadata. The app reports archived duplicates and offers the existing restore action.

The [API contract](../api-contract.md#get-apiv1sourceslibrary) describes source intake, result states, supported formats, and limits. The [database migration guide](../DATABASE_MIGRATIONS.md#evidence-storage-and-upgrade) covers migration and recovery. Local vector embeddings and Gemini review are tracked by RAG-01. Citation navigation is tracked by EV-02.

## Acceptance

- Queue five mixed files and verify ready, duplicate, invalid-file, and retry behavior. Open a ready source, download byte-exact original content, and search for a phrase. Repeat on mobile with a typed or pasted note.
- Check one-based PDF, line, and record locators, CSV/TSV multiline input, scanned PDF guidance, permissions, archive and restore, file limits, and duplicate convergence under concurrency.
- Verify private storage with both adapters, migrate a legacy original and citation, test safe recovery, and run a fresh migration, Alembic schema check, backend tests, frontend tests, typecheck, and production build.
