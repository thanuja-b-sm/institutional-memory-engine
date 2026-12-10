# Knowledge Graph

## What it does

The Knowledge Map connects useful facts from documents, saved findings, incidents, and decisions. It shows concepts as nodes and their connections as links. Each AI-proposed link keeps a quote and a reference to the source that supports it.

## What happens after a document upload

1. The app saves the document and extracts searchable passages.
2. The configured Gemini or OpenRouter model summarizes the document and drafts cited findings.
3. When that analysis completes, the app runs the existing workspace knowledge extraction. It looks for concepts and relationships supported by source passages and other workspace records.
4. The app checks the model's quotes against the supplied text. It saves supported concepts in `entities` and links in `knowledge_edges`; source quotes and passage references go in `knowledge_edge_evidence`.
5. AI-proposed links enter the existing pending-review state. A workspace member can inspect and review them in the Knowledge Map. The “Discover links” action remains available to run extraction again.

If graph extraction fails, the saved document and its summary remain available. The failure is logged, and a member can try “Discover links” later.

## Main records

- `entities`: reusable concepts such as causes, actions, outcomes, and responsibilities.
- `knowledge_edges`: directional relationships between concepts and workspace records.
- `knowledge_edge_evidence`: source documents, passages, quotes, and evidence roles for each relationship.
- `memory_insights` and `insight_evidence`: approved workspace findings and their citations.

The graph is built from these records when the Knowledge Map is opened. It does not copy whole documents into graph nodes.

## Model and privacy

Graph extraction uses the server-configured AI provider and workspace request limit. Document passages and relevant workspace records are sent to that provider. The Knowledge Map is workspace-scoped and checks access before reading or changing graph data.
