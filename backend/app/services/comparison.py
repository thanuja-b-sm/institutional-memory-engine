"""Bounded lexical retrieval and citation binding for one comparison."""

import re

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.source import Source, SourceChunk, SourceStatus
from app.schemas.comparison import STAGES, ComparisonResponse, ComparisonStage, DraftComparison
from app.schemas.memory import EvidenceReferenceSchema
from app.services.memory_repository import NotFoundError

PASSAGE_LIMIT = 12
PASSAGES_PER_SOURCE = 3


def find_passages(
    db: Session, *, organization_id: str, question: str, source_ids: list[str]
) -> list[EvidenceReferenceSchema]:
    selected = set(source_ids)
    sources = {
        source.id: source
        for source in db.scalars(
            select(Source).where(Source.organization_id == organization_id, Source.id.in_(selected))
        )
    }
    if selected != sources.keys():
        raise NotFoundError("One or more documents are unavailable in this workspace.")

    words = list(dict.fromkeys(re.findall(r"[^\W_]+", question.casefold())))[:32]
    if not words:
        return []
    query = func.to_tsquery("english", " | ".join(words))
    vector = func.to_tsvector("english", SourceChunk.content)
    score = func.ts_rank_cd(vector, query)
    ranked = (
        select(
            SourceChunk.id.label("chunk_id"),
            score.label("score"),
            func.row_number().over(
                partition_by=SourceChunk.source_id,
                order_by=(score.desc(), SourceChunk.chunk_index),
            ).label("source_rank"),
        )
        .join(Source, Source.id == SourceChunk.source_id)
        .where(
            Source.organization_id == organization_id,
            Source.id.in_(selected),
            Source.status == SourceStatus.COMPLETED.value,
            Source.archived_at.is_(None),
            or_(Source.metadata_["hasOriginal"].as_boolean().is_(True), SourceChunk.metadata_["verbatim"].as_boolean().is_(True)),
            vector.bool_op("@@")(query),
        )
        .subquery()
    )
    chunks = db.scalars(
        select(SourceChunk)
        .join(ranked, ranked.c.chunk_id == SourceChunk.id)
        .where(ranked.c.source_rank <= PASSAGES_PER_SOURCE)
        .order_by(ranked.c.source_rank, ranked.c.score.desc(), SourceChunk.id)
        .limit(PASSAGE_LIMIT)
    )
    passages = []
    for chunk in chunks:
        source = sources[chunk.source_id]
        passages.append(EvidenceReferenceSchema(
            id=f"chunk-{chunk.id}",
            source_id=source.id,
            source_chunk_id=chunk.id,
            document_code=source.metadata_.get("code") or source.id,
            document_title=source.name,
            page_number=chunk.page_number,
            pdf_page=chunk.pdf_page or (chunk.page_number if source.metadata_.get("hasOriginal") else None),
            section=chunk.chapter_section,
            heading=chunk.heading,
            excerpt=chunk.content,
            verbatim=chunk.verbatim,
            captured_at=source.uploaded_at.isoformat(),
            publication_date=source.publication_date,
        ))
    return passages


def bind_comparison(draft: DraftComparison, passages: list[EvidenceReferenceSchema]) -> ComparisonResponse:
    by_id = {passage.source_chunk_id: passage for passage in passages}
    by_stage = {item.stage: item for item in draft.stages}
    if any(chunk_id not in by_id for item in draft.stages for chunk_id in item.chunk_ids):
        raise ValueError("Comparison used a citation outside the search results.")
    return ComparisonResponse(
        outcome=draft.outcome,
        passages=passages,
        can_compare=True,
        stages=[
            ComparisonStage(
                stage=stage,
                claim=by_stage[stage].claim,
                citations=[by_id[chunk_id] for chunk_id in by_stage[stage].chunk_ids],
            )
            for stage in STAGES
        ],
    )
