# Architecture

The application runs as a React client, a FastAPI service, and a PostgreSQL database. In development, Vite proxies `/api/v1` to FastAPI.

```text
Curated manifests and cached records  -> case import    --+
Browser multipart uploads            -> local extraction +-> PostgreSQL
Browser React workspace              <-> FastAPI       <-+
```

## Documents, decisions, and evidence

- `sources` stores document metadata and SHA-256 checksums. `source_originals` stores original user uploads separately from metadata so ordinary reads do not load file bytes. `source_chunks` stores the extracted text with stable IDs and PDF page positions where available.
- Uploads extract text synchronously using the existing PDF parser or UTF-8 decoding. The server commits metadata, original bytes, and passages in one transaction. A workspace-scoped content checksum determines the source ID, so retried and concurrent identical uploads resolve to the same record. Uploading text leaves the graph and findings untouched.
- The case-study import reads versioned manifests and local copies of public records. It validates short anchors and matches the complete text for excerpts marked verbatim. Other curated passages are summaries. Evidence references use the stored chunk as the source of its text and location when one is linked. The retrieval checksum covers the downloaded file, and the anchor check covers the text string specified by the manifest.
- Relationship evidence and insight evidence point to sources and chunks. Relationship review status, evidence availability, and the type of evidence are separate fields. Analyst findings use a distinct classification from primary records.
- The browser opens a lightweight workspace response with findings and document summaries. Document passages, timeline entries, and connections load on demand. The graph visualization is a separate browser chunk. The URL identifies the workspace and selected finding or record, and the original download has its own authorized route.

## Access and operations

Application accounts are provisioned by the CLI. Passwords are hashed with Argon2id. The server stores hashes of opaque session tokens and issues an HttpOnly cookie. Mutations check Origin and a session-bound CSRF token, and all business routes check organization membership. Owners, admins, and members can upload. Viewers can read records and download files within their workspace.

Uploads use the existing PostgreSQL service and no separate file store or queue. For any public deployment, set a request-body limit at the HTTP ingress as well as the application file limit.

## Evidence search and comparison

**Find passages** runs a PostgreSQL full-text query limited to the selected workspace documents. It considers uploaded text and verified excerpts from the curated case, excludes curated summaries, and returns at most three passages per document and twelve passages overall. The browser can open any match through the same evidence view used by the case and connections.

**Compare with Gemini** is a separate user action. The service sends the question and the retrieved passages in one bounded server-side HTTP call. Pydantic checks the three stages and rejects claims without citations. The server rejects citations outside the retrieved set and resolves all displayed passages and locations from PostgreSQL. A cited claim still needs human review. Live comparison needs a server-side `GEMINI_API_KEY`. Configure `GEMINI_MODEL` if using a different model from the default. Local search and tests use no Google credentials.

## Workspace UI

Case, Compare, Timeline, Documents, Connections, and Account share the workspace header, page headings, controls, row styles, and feedback states. The relationship map is optional and loads only when opened. Case evidence and comparison results use the same passage list and evidence dialog.
