"""Workspace-scoped lexical search over stored source passages."""

import re

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.source import Source, SourceChunk
from app.schemas.memory import EvidenceReferenceSchema
from app.services.memory_repository import NotFoundError, eligible_passages, serialize_passage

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
    query = func.to_tsquery("simple", " | ".join(words))
    vector = SourceChunk.search_vector
    score = func.ts_rank_cd(vector, query)
    ranked = (
        eligible_passages(select(
            SourceChunk.id.label("chunk_id"),
            score.label("score"),
            func.row_number().over(
                partition_by=SourceChunk.source_id,
                order_by=(score.desc(), SourceChunk.chunk_index),
            ).label("source_rank"),
        ))
        .join(Source, Source.id == SourceChunk.source_id)
        .where(
            Source.organization_id == organization_id,
            Source.id.in_(selected),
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
    return [serialize_passage(sources[chunk.source_id], chunk) for chunk in chunks]
