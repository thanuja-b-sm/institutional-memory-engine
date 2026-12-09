# Institutional Memory Engine Requirements

## 1. Product summary

Institutional Memory Engine (IME) preserves the reasoning behind important organizational decisions and helps future decision-makers determine whether those decisions still apply.

IME is a memory and decision-continuity layer above existing operational systems. It connects decisions with their rationale, assumptions, evidence, scope, outcomes, and later reviews. It does not replace ERP, factory-management, HR, quality, maintenance, or reporting systems.

## 2. Core problem

Organizations often preserve the final instruction but lose the context that made it reasonable. When managers, employees, or circumstances change, people continue following old decisions because nobody can explain:

- why the decision was made;
- what evidence supported it;
- which assumptions were true at the time;
- who or what the decision originally covered; and
- when it should have been reconsidered.

IME must make that context easy to find and make historical decisions reviewable without automatically changing them.

## 3. Product principle

An old decision is not automatically wrong. Its age or a change in circumstances is a reason to review it, not proof that it should be replaced.

Human decision-makers remain responsible for reaffirming, revising, expiring, or revoking decisions. AI may identify relevant evidence and suggest a review, but it must not make the final organizational decision.

## 4. Primary use cases

### 4.1 Marketing schedule decision

An organization decided in 2023 to publish major social-media posts at 7:30 PM because audience analysis showed strong engagement at that time. In 2026, new analytics indicate that audience behavior may have shifted to 9:00 PM.

IME should show the original rationale and evidence, identify the newer conflicting evidence, recommend a human review, and preserve the final outcome: reaffirm 7:30 PM, change the schedule, use platform-specific schedules, or commission a new study.

### 4.2 University field-visit restriction

An organization restricted field visits from a university after an incident involving a particular student group. Years later, a different group submits a request under improved procedures.

IME should connect the request to the historical restriction, show the original incident and its scope, highlight that the people and circumstances differ, and support a fresh human assessment rather than blindly applying the old restriction.

### 4.3 Tea-factory operational decisions

For a tea factory, IME should connect production, quality, maintenance, supplier, inspection, incident, and management records. A manager investigating a quality problem should be able to see prior decisions, their supporting evidence, related machine or batch history, corrective actions, and whether earlier actions worked.

## 5. Target users

- **Decision owner:** approves or maintains a decision.
- **Manager or reviewer:** reassesses a decision when its review condition is met.
- **Subject-matter contributor:** supplies evidence, assumptions, outcomes, or comments.
- **New employee or successor:** needs to understand inherited decisions and organizational history.
- **Auditor or investigator:** needs traceable evidence and decision history.

## 6. Decision record requirements

Every important decision should support these first-class fields:

- decision statement;
- status and lifecycle state;
- rationale;
- assumptions;
- alternatives considered;
- decision authority and contributors;
- affected department, process, people, asset, or policy;
- scope and exclusions;
- effective date and optional expiry date;
- review date or review conditions;
- supporting evidence links;
- expected outcome;
- observed outcome;
- review history;
- superseded, revised, expired, or revoked relationship to other decisions.

Evidence links must reference stored sources and passages where possible. A decision summary must never be treated as a substitute for the underlying evidence.

## 7. Decision lifecycle

The minimum lifecycle is:

1. **Proposed** — being considered but not approved.
2. **Approved** — recorded with its rationale and authority.
3. **Active** — currently being followed.
4. **Under review** — a person is reassessing its relevance.
5. **Reaffirmed** — reviewed and retained without material change.
6. **Revised** — replaced by a new version while preserving the previous record.
7. **Expired or revoked** — no longer applicable, with the reason recorded.

All lifecycle changes must be auditable and must preserve the previous state.

## 8. Core workflows

### 8.1 Capture a decision

1. A user creates a decision record.
2. The user records the decision, rationale, assumptions, scope, authority, and review conditions.
3. The user links supporting documents and exact evidence passages.
4. An authorized reviewer approves the record.
5. IME makes the approved decision visible in the Decision Explorer.

### 8.2 Explain an existing decision

From any decision, a user can select **Why does this decision exist?** and see:

- the current decision;
- the original rationale;
- assumptions and alternatives;
- approver and effective date;
- supporting evidence;
- changes in scope;
- previous reviews and outcomes; and
- linked entities, events, and related decisions.

### 8.3 Review a decision

1. A review is triggered manually, by a review date, or by a detected change in relevant evidence.
2. IME presents the original evidence alongside current evidence.
3. A human reviewer records the assessment.
4. The decision is reaffirmed, revised, expired, or revoked.
5. The new outcome is linked to the previous decision; the original remains readable.

### 8.4 Investigate an operational issue

1. A user opens an incident, quality issue, or operational question.
2. IME retrieves related decisions, events, entities, sources, and prior findings.
3. The user explores the timeline and evidence.
4. The user records a new finding or decision with citations.

## 9. Decision Explorer requirements

The Decision Explorer should provide:

- active decisions;
- decisions awaiting review;
- decisions with missing or weak evidence;
- decisions challenged by newer evidence;
- recently reaffirmed or revised decisions;
- filters by department, process, owner, status, date, and affected entity;
- a decision detail view with history and evidence;
- a timeline of decision versions and reviews; and
- links to related documents, incidents, machines, suppliers, people, and outcomes.

## 10. Intelligence requirements

IME may provide four kinds of assistance:

- **Historical intelligence:** explain why a decision was made.
- **Contextual intelligence:** compare original conditions with current conditions.
- **Contradiction intelligence:** identify new evidence that may challenge an assumption or outcome.
- **Continuity intelligence:** help successors understand inherited decisions.

AI-generated claims must cite the source records used. Unsupported claims, invented citations, and automatic decision changes are not acceptable.

## 11. MVP scope

The first useful implementation should include:

- a first-class decision data model;
- create, edit, view, and archive decision records;
- rationale, assumptions, scope, authority, effective date, and review condition fields;
- source and passage evidence links;
- lifecycle and immutable decision history;
- a Decision Explorer list and detail view with status, review, missing evidence, and ownership filters;
- a **Why does this decision exist?** action;
- manual review initiation and recording;
- explicit human outcomes: reaffirm, revise, expire, or revoke;
- existing authentication and organization-level access control; and
- one end-to-end demonstration using the 7:30 PM scenario.

## 12. Ask Memory

- A workspace member with read access can ask one question at a time across documents, notes, approved decision versions, and incidents. A user can choose evidence types and narrow the document scope.
- Local results show ranked excerpts. Links open the exact passage, decision version and field, or incident field.
- Workspace owners and admins approve external use independently from Gemini decision comparisons. An editor reviews the exact question and chosen excerpts before sending. The resulting claims cite the supplied excerpts. Insufficient evidence and provider failure preserve the local results.
- Questions and answers are transient. An editor can save a separate finding with document passage citations.

## 13. Later scope

The following should follow the MVP rather than block it:

- connectors to TeaLeaf, ERP, Google Drive, Slack, email, Jira, or other systems;
- scheduled ingestion and change detection;
- recurring, multi-turn Ask Memory conversations and offline answer generation;
- automatic entity and relationship extraction;
- review suggestions from new evidence;
- recurring-issue and trend detection;
- notifications and review assignments; and
- dashboards for quality, maintenance, compliance, and operational learning.

## 14. Non-functional requirements

- **Traceability:** every important generated statement links to its source evidence.
- **Access control:** users can only see decisions and evidence within authorized organizations and workspaces.
- **Auditability:** decision changes, reviews, and lifecycle transitions are retained.
- **Human control:** AI suggestions never directly approve, reject, or modify organizational policy.
- **Explainability:** users can distinguish source text, human-entered content, and AI-generated suggestions.
- **Data safety:** secrets remain server-side; sensitive records are not sent to an AI provider without an explicit data-policy decision.
- **Usability:** a new manager should understand an inherited decision without needing the original decision-maker present.

## 15. Success criteria

The MVP is successful when a new manager can:

1. open an inherited decision;
2. understand why it was made;
3. inspect the supporting evidence;
4. see whether its assumptions still hold;
5. record a review outcome; and
6. preserve a traceable relationship between the original and updated decision.

The demonstration should make the value immediately clear: the organization does not merely remember what it decided; it remembers why, under which conditions, and what happened afterward.
