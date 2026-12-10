# Knowledge Graph: Implementation Details

## Purpose

This change connects successful AI document analysis to the project's existing Knowledge Map. It asks the configured model to find useful concepts and relationships in workspace evidence, checks the model's citations, and saves supported graph data for members to review.

The graph is assembled from existing records. This change adds no database tables or migration.

## End-to-end flow

1. A member uploads a supported document or note. The intake service stores the source and its searchable passages.
2. `generate_analysis` sends a bounded selection of passages to the configured Gemini or OpenRouter model. It generates the document summary and finding drafts, verifies their citations, and saves the analysis.
3. If the saved analysis status is `completed` or `partial`, `generate_analysis` calls `extract_workspace_knowledge`.
4. The knowledge extractor builds bounded workspace context from completed sources and available incidents, decisions, and approved findings. It requests concepts and relationships from the configured model.
5. The service accepts only citations with labels from its context and quotes that match the supplied text. Unsupported items are omitted.
6. Accepted concepts and links are saved in the existing graph records. AI-proposed relationships are marked `pending_review` and `origin=ai`.
7. Members open the Knowledge Map to inspect the graph, evidence quotes, and source passages. An editor can approve or reject a pending relationship.

The same flow runs when a member retries document analysis. Failed analyses do not trigger graph extraction.

## Services and records

### Document analysis trigger

`backend/app/services/document_analysis.py` owns the trigger. It runs only after the document analysis has been committed as `completed` or `partial`. The graph extraction result is recorded in request tracing as `document_analysis_graph_linked`.

Graph extraction is best-effort. If it raises an error, the service rolls back that graph transaction and logs `document_analysis_graph_link_error`. The already committed document analysis remains saved, and the upload or retry response still returns its analysis. Members can run **Discover links** from the Knowledge Map to retry extraction.

### Existing graph records

- `entities` stores reusable concepts such as causes, departments, responsibilities, actions, and outcomes.
- `knowledge_edges` stores directed relationships between graph concepts and existing workspace records.
- `knowledge_edge_evidence` stores evidence role, source and passage IDs, and the supporting quote for a relationship.
- `sources` and `source_chunks` keep the original document and its passages.
- `memory_insights` and `insight_evidence` keep approved workspace findings and their evidence.

Concepts are reused by normalized name and type where possible. Existing incidents and decisions can be connected directly rather than copied as new graph concepts. Relationships that already have an active matching link are merged, including their evidence.

## Evidence checks and review

Model output is not trusted as a citation by itself. Each citation label must refer to context that was actually supplied to the model, and its quote must match the supplied source excerpt under the project's whitespace and Unicode punctuation normalization. Verified evidence is linked to the correct source, passage, incident, or decision version.

AI-created graph links stay pending review. This is separate from the document's finding drafts: this change does not automatically approve graph links or turn document drafts into saved `MemoryInsight` records. An authorized workspace member can review graph links using the existing edge review flow.

## Limits and model configuration

The feature uses the server's existing `LLM_PROVIDER`, `GEMINI_MODEL` / `OPENROUTER_MODEL`, and API key settings. It also uses the existing workspace provider request limit.

The current knowledge extraction context is bounded: up to 10 incidents, 10 decisions, 24 approved findings, and 10 completed sources. It takes up to 4 active passages per source, clips each passage to 1,100 characters, and caps passage text at 26,000 characters total. The document analysis and graph extraction are separate model calls, so a successful upload can take longer and use an additional provider request.

## Failure investigation

Useful request trace events include:

- `document_analysis_stored`: the analysis run was saved.
- `document_analysis_graph_linked`: graph extraction completed; the event includes created entity, proposed edge, and omitted item counts.
- `document_analysis_graph_link_error`: graph extraction failed; the event includes the exception type.
- `workspace_knowledge_extracted`: the extractor finished and reports its counts.

The graph tables were added by the existing Knowledge Map migration `d4f1a8c2e9b0`. A development database must be upgraded to the repository's current Alembic head before the Knowledge Map can load.

## Verification

Frontend typecheck, the frontend test suite, and the production build pass on this branch. Backend tests that do not need PostgreSQL pass. Database-backed backend tests require the `vector` extension to be enabled in the disposable test database before its migrations can run.
