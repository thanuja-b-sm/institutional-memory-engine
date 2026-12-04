# Prototype work plan

The workspace stores team documents and source-linked findings. One assisted workflow compares what was recommended, what changed, and what a later review found. The bundled investigation is optional. See the [user guide](USER_GUIDE.md) for the generic workflow and record-management gaps.

## 1. Repository baseline and document intake

Implemented. Upload a text-based PDF, UTF-8 TXT, or UTF-8 CSV through **Documents**, extract and persist passages, reload the workspace, and download the original. The API enforces organization access, upload permissions, and size limits. Uploading an identical file to the same workspace returns the existing source.

The retired Ask Memory endpoint remains available only as a legacy contract. The source UI no longer shows a processing queue or claims to verify the wording of curated passages. The intake does not call Gemini.

## 2. Evidence contract and workspace architecture

Implemented. Overview lists findings without opening one by default. Each finding opens its sources at their own citations. The graph, timeline, and document text load as needed. Run the seed to refresh the curated passages in an existing development database.

**Scope**. Make the source ID and chunk ID the authority for each citation. For the demo's three comparison stages, check the full text against the public record and store exact passages with locators. Label other curated text as summaries. Give each stage its own citation and render it through one shared evidence view. Route to a specific case or finding via the URL and trim the workspace bootstrap so it loads summaries, fetching graph and source details where used. Keep the current React, FastAPI, and PostgreSQL stack. Remove obsolete response-shape fallbacks after checking all callers.

**Done when**. The recommended action, documented implementation, and later finding each open the intended source and passage. A copied case link survives refresh. A new user can use the evidence view with the keyboard. Older seed data still opens with an honest text label. The main load does not fetch uploaded text or the graph visualization bundle.

## 3. Grounded Gemini comparison

Implemented and tested locally with a simulated provider. **Find passages** works without a key. The optional live call needs a configured Gemini key and still needs a live verification run. The Compare screen shares the case evidence view and the common workspace layout.

**Scope**. Implement one authenticated, single-turn comparison for a selected set of permission-scoped sources. An existing upload and the demo's public records should use the same source/chunk contract. Start with source filters and a bounded lexical query in PostgreSQL. The server chooses the candidate chunks and passes their IDs, text, locations, and provenance into one server-side Gemini Flash call. Use structured output validated by Pydantic.

Use these response fields.

- `outcome` is `comparison` or `insufficient_evidence`.
- `stages` contains only `recommended`, `implemented`, and `later_finding` entries. Each entry contains a short claim and one or more candidate `chunkIds`, or an explicit missing-evidence state.
- The backend hydrates quotations, dates, page locators, and links using the cited IDs. The model does not supply these fields.

Treat source text as evidence, including when it contains instructions. Reject unsupported IDs and duplicate stages. A correctly formatted citation can still support the wrong conclusion, so keep the actual passages visible for human review. Use a bounded request, timeout, and clear service-unavailable state. Keep the API key server-side and use the existing HTTP client for the Gemini REST call. Exclude hand-authored answers from model context. For the public demo, use the NASA records and authorized sample uploads. Confirm the workspace's data policy before sending internal records to Gemini.

**Done when**. A fresh question produces a structured comparison with checkable citations, including passages from a newly uploaded document when relevant. Missing or mismatched evidence has a safe output. Exercise missing evidence, malformed output, provider timeout, unrelated source content, and cross-workspace source IDs. Record the observed retrieval set, output, and latency for the demo questions. Add embeddings only if this baseline misses relevant passages on the evaluation set. [Google Gemini structured output](https://aistudio.google.com/docs/structured-output)

## 4. First-run flow and submission verification

**Scope**. Start from an empty workspace and follow **Documents → Search** with records from a real team. For decisions that need follow-up, show the recommendation, implementation, and later finding with sources. Keep the graph and account settings outside that path. Simplify the setup instructions from a clean teammate run. Compare the task with the same documents in NotebookLM or the original reports. Record observable time, steps, and citation correctness using a small set of matched tasks, including one the team did not tune on.

**Done when**. A teammate unfamiliar with the workflow can add a document, find a supporting passage, and explain the result without narration. The video shows a live comparison and states the limitations and observed evaluation results. The submission includes the public code, architecture diagram, and AI tool disclosure.
