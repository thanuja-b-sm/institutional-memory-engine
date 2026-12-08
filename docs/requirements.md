# Product requirements

The first release supports teams that need to revisit an existing decision when an incident or new evidence changes its context.

## 1. WS-01 — Workspace access

- Authorized users can create, name, and switch workspaces.
- Owners and admins can grant existing accounts member or viewer access, change those roles, and remove access.
- Every record read, write, search, citation, and original download checks the user's membership in the requested workspace.

## 2. EV-01 — Evidence intake

- Owners, admins, and members can queue up to five text-based PDF, UTF-8 TXT, CSV, or TSV files, or create a titled TXT note by typing or pasting. CSV accepts comma or semicolon delimiters.
- The app preserves each private original byte for byte and keeps searchable, versioned passages with available page, line, or record locators. A retry with identical bytes in the same workspace returns the existing source, including an archived source.
- The app shows effective size limits, transfer and preparation status, and per-item recovery. Valid image-only PDFs are rejected with an OCR instruction. Viewers can find, read, and download evidence.
- The Documents experience follows the [UI and UX rulebook](UI_UX_RULEBOOK.md). EV-02 tracks citation navigation.

## 3. EV-02 — Verifiable citations

- A citation opens the stored passage and shows an available PDF page, text line range, or CSV record range.
- The user can access the original from the citation. Authorized users can still read existing citations and originals after the source is archived.

## 4. MEM-01 — Record capture and matching

- Members can draft decisions and log incidents. Records can link the affected asset or lot and supporting evidence.
- Users can find related decisions, incidents, and passages from their workspace. Matching uses text, recorded identifiers, and existing links.

## 5. RAG-01 — Grounded review assistance

- Gemini can compare the rationale for an inherited decision with current evidence in an authorized workspace.
- A generated claim links to the passages supplied for that request. The review shows where evidence is missing. Passage search and manual review remain available during a provider outage.
- Only workspaces approved for provider use can send selected evidence to Gemini. Provider credentials stay server-side.

## 6. DEC-01 — Decision review

- A decision records its rationale, assumptions, scope, authority, effective date, review condition, and evidence.
- An authorized reviewer can reaffirm it, approve a revised version, or defer for more evidence. Each outcome includes a reason.

## 7. AUD-01 — Version and review history

- A revision preserves the previous approved version and its evidence links.
- Decision history shows effective dates, reviewer, outcome, and evidence. Only an authorized human approval can change the active decision.
- The review outcome and active-version change are saved together. Concurrent submissions produce one outcome per review.

## 8. OPS-01 — Local setup and verification

- A teammate can install and run the app locally using the setup guide and create an empty workspace.
- Automated checks cover workspace isolation, evidence intake, citation access, and the decision-review workflow.
