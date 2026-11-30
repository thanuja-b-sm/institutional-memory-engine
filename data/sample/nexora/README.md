# Nexora Seed Fixtures & Data Integrity Notes

Normalized JSON seed fixtures extracted strictly from [nexoraData.ts](../../../frontend/src/data/nexoraData.ts) without inventing documents, excerpts, or page numbers.

## Fixture Inventory

| File | Records | Notes |
| :--- | :---: | :--- |
| `organization.json` | 1 | `org-nexora` (`Nexora Trading & Distribution`) |
| `entities.json` | 31 | Preserves all original entity IDs, types, departments, metadata, and `layout_hint` coordinates |
| `sources.json` | 7 | 4 `completed`, 1 `processing`, 1 `pending`, 1 `failed` (`SRC-007`); 6 `source_chunks` from real `rawExcerpt` strings (`SRC-001`–`SRC-006`) |
| `relationships.json` | 42 | All 42 preserve `review_status = "verified"`; `evidence_status` is calculated independently (`14` `supported`, `1` `unavailable`, `27` `missing`), with `15` `relationship_evidence` rows |
| `events.json` | 8 | Chronological timeline events + `32` `event_entities` associations |
| `insights.json` | 3 | Memory insights + `6` `insight_evidence` associations |

## Documented Normalization Transformations

1. **Source `uploaded_at` Timestamps:** Human-readable timestamps such as `"2026-11-09 12:04"` in `nexoraData.ts` were normalized to timezone-aware UTC ISO-8601 (`"2026-11-09T12:04:00Z"`).
2. **Source Metadata Fields:** `fileSizeKb` was converted to `file_size_bytes` (`fileSizeKb * 1024`), and `mime_type` was mapped deterministically from `fileType` (`PDF`, `CSV`, `DOCX`, `TXT`). `storage_path` and `checksum_sha256` remain `null` because no binary documents are stored.
3. **Chunks Only When Content Exists:** `SRC-001` through `SRC-006` each receive 1 `source_chunk` containing the exact `rawExcerpt` string; `SRC-007` (failed encrypted PDF) receives **0** chunks.

## Known Seed Data-Quality Issues (Preserved Transparently)

1. **Verified Relationships Without Citations (`27` of `42`):** In `nexoraData.ts`, all 42 relationships carry `verified: true`, yet only 14 have an `evidenceRef` object. The seed keeps `review_status = "verified"` while setting `evidence_status = "missing"` on the 27 uncited edges rather than fabricating citations.
2. **`D-011` References Failed Source `SRC-007`:** Entity `D-011` (`Decision D-011`) references `SRC-007` (`Q3_Legacy_SupplierA_Scan_Corrupted.pdf`, `status = "failed"`). `REL-028` (`D-011 DOCUMENTED_IN DOC-POL-04`) preserves this historical reference via a `relationship_evidence` record pointing to `SRC-007` with `availability_status = "unavailable"`, and sets `REL-028.evidence_status = "unavailable"`.
3. **`DOC-POL-04` Has Empty `evidenceRefs`:** No supporting passage or chunk was fabricated for `DOC-POL-04`.
4. **`INS-003` Supporting Source Gap & Ordering:** `INS-003` compares `POL-04` (`SRC-007`, failed) against `REP-009` (`SRC-002`), while `supportingSourceIds` references `SRC-002` and `SRC-001`. Both `SRC-002` (`challenges`, p. 6) and `SRC-001` (`contextual`, p. 3) are linked using their actual excerpts rather than inventing `POL-04` text. Note that `insights.json` orders `INS-003.evidence` as `["SRC-002", "SRC-001"]` whereas PostgreSQL queries return `insight_evidence` ordered by `source_id` ascending (`["SRC-001", "SRC-002"]`); frontend evidence resolution matches by `sourceCode` (`insight.newEvidence.sourceCode`) rather than array index.
5. **Status Wording (`At Schedule Risk` vs. `Delayed`):** Preserved verbatim from `nexoraData.ts` for future copy alignment.
