# AI document summaries and finding drafts

## Product flow

1. A new upload or note is parsed and saved with its original and searchable passages.
2. Before intake returns, the configured Gemini or OpenRouter model receives up to twenty evenly sampled active passage excerpts (at most 30,000 characters total) and drafts a document summary and cited findings.
3. The run, provider/model, prompt version, summary, findings, and processing outcome are stored. Every proposed quote must match the exact excerpt provided to the model. An AI provider failure does not undo the source upload.
4. After a completed or partial analysis, the configured model also extracts concepts and relationships for the Knowledge Map. Citations are checked against stored passages. New graph links follow the existing pending-review workflow. If graph extraction fails, the document analysis remains available and graph discovery can be retried from the Knowledge Map.
5. The document page displays the summary and findings. Members can edit or dismiss drafts. Approval creates a normal workspace finding with passage citations; rejected and pending drafts stay out of saved knowledge.

## Implementation

- The feature uses the server side `LLM_PROVIDER`, `GEMINI_MODEL` / `OPENROUTER_MODEL`, and API key settings. It shares the existing five-requests-per-minute workspace provider limit and does not depend on the separate Ask Memory or decision-comparison workspace approval switches.
- `document_analyses` keeps versioned runs, including failed and retried runs. JSON finding state records pending, rejected, and approved outcomes and reviewer metadata.
- Successful document analysis triggers the existing workspace knowledge extraction service. It reuses normalized concept nodes, stores cited relationships as `knowledge_edges` with `knowledge_edge_evidence`, and leaves AI-proposed links pending review. The separate “Discover links” action remains available.
- Analysis and review routes authorize every read and write against the source workspace. Writes require CSRF and a workspace write role. Citation approval rechecks that passages belong to the same active source extraction.
- The upload page and document view disclose that document text is sent to the configured external AI provider.

## Acceptance

- Upload PDF, TXT, CSV, TSV, and a note; each new source displays an AI summary and draft findings in its detail view.
- Verify model output with invalid passage labels or non-verbatim quotes is rejected and stored as a failed analysis, while the source stays searchable and its original remains downloadable.
- Edit a draft, dismiss and restore a draft, and approve one. Confirm approved findings appear in Overview with source passage links; drafts do not appear in saved findings.
- Confirm workspace isolation, viewer read-only behavior, archived-source review restrictions, retry behavior, and OpenRouter/Gemini model selection.
