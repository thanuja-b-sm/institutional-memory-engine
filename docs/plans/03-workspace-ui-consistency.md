# Workspace consistency and evidence lookup

[Roadmap](../ROADMAP.md#ux01--workspace-consistency-and-retrieval) · [User guide](../USER_GUIDE.md) · [PR #11](https://github.com/thanuja-b-sm/institutional-memory-engine/pull/11)

## Design decisions

- Use a single workspace frame for lists, details, focused workflows, and settings. Keep top-level titles aligned across navigation. Use shared page actions, buttons, fields, tabs, feedback, and focus styling. Sign In uses the same visual components in a focused authentication layout.
- Lead Overview with up to three open findings, three distinct due or open decision reviews, and three documents with processing errors. Fetch reviews independently from workspace data. Show recent records and keep all findings available, including archived ones. Expose editing actions according to the workspace role.
- Use the same expanding composer and searchable scope dialog in Ask Memory and Search. Each submission runs one independent lookup. Show the submitted question with its response and use the same evidence row for document citations. Keep Gemini opt-in and show the exact outbound content before each send.
- Keep current routes, data formats, API calls, and workspace permissions. No migration is required.

Interaction references [ChatGPT release notes](https://help.openai.com/en/articles/6825453-chatgpt-release-notes) · [Gemini web guide](https://support.google.com/gemini/answer/13275745?hl=en-gb) · [NotebookLM chat guide](https://support.google.com/gemininotebook/answer/16179559)

## Acceptance and verification

| Area | Check |
| --- | --- |
| Layout | Overview, library, intake, source, passage, finding, retrieval, decisions, incidents, settings, and sign-in fit the viewport. Top-level workspace headings share an anchor across routes. |
| Overview | Mixed queues link to records, overlapping reviews appear once, a review failure can be retried, an empty workspace provides a next action, and archived findings remain available. |
| Composer and scope | Multiline input grows and caps its height. Enter, Shift+Enter, and IME behave independently. Source search, selection limits, keyboard dismissal, restored focus, and source and finding preselection work. |
| Retrieval and citations | Search and Ask Memory display results and empty states. Failed local retrieval can be retried. Excerpts expand, citations restore session state and focus on return, and findings can be saved with source passages. |
| Provider and roles | Preview discloses the exact payload. Cancel and confirm are separate actions. Editing the question or scope requires a new lookup. Viewers can retrieve evidence with writing and provider actions restricted. |
| Related workflows | File and note intake, decision and incident creation, draft review, and workspace settings use the shared frame and controls. |

Frontend typecheck, 12 tests, and the production build passed. Chrome verification used controlled workspace and Gemini responses at 320, 768, and 1440 CSS pixels. The visual and interaction checks covered layout alignment, long titles and excerpts, keyboard focus, draft saving, mobile touch selection, and 200% reflow. The existing live Gemini billing limitation is tracked under [A01](../ROADMAP.md#a01--ask-memory-and-decision-continuity).


## Follow-up verification

A sign-in regression occurred when Overview tried to format imported finding date labels as timestamps. Overview now renders those records with **Date unavailable** and sorts dated records first. An automated rendering check covers the older data format.

Chrome signed in through FastAPI against disposable PostgreSQL data with an imported date label, opened Overview, ran Ask Memory and Search, and returned from a citation. The same flow passed at 320 CSS pixels with the resize observer unavailable. A long-results check at 320 CSS pixels confirmed that citations open at the top and return to the exact result scroll position and link focus. The composer stays visible in an empty Search workspace, and Ask Memory displays the eligible document count for its default scope.


## Desktop alignment refinement

Use the same desktop title position and first-control baseline as Documents. Ask Memory and Search share a centered column for the composer and response. The Decisions and Incidents registers use the full list width, with filters above the records and related-record matching available below the list.

Chrome checks at 1024, 1280, 1440, and 1920 CSS pixels confirmed the same title anchors, control baseline, and register dimensions across the relevant routes. The desktop interaction checks covered the decision filters, related-record lookup, review detail, and both retrieval responses.
