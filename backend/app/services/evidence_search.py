"""Workspace-scoped lexical search over stored source passages."""

import re

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.request_trace import trace
from app.models.source import Source, SourceChunk
from app.schemas.memory import EvidenceReferenceSchema
from app.services.memory_repository import NotFoundError, eligible_passages, serialize_passage

PASSAGE_LIMIT = 12
PASSAGES_PER_SOURCE = 3


def lexical_query(question: str):
    words = list(dict.fromkeys(re.findall(r"[^\W_]+", question.casefold())))[:32]
    return func.to_tsquery("simple", " | ".join(words)) if words else None


def passage_scope(query, organization_id: str | None, source_ids: list[str] | None):
    scoped = eligible_passages(query.select_from(SourceChunk).join(Source, Source.id == SourceChunk.source_id))
    if organization_id is not None:
        scoped = scoped.where(Source.organization_id == organization_id)
    return scoped.where(Source.id.in_(source_ids)) if source_ids is not None else scoped


def find_passages(
    db: Session, *, organization_id: str, question: str, source_ids: list[str] | None,
    limit: int = PASSAGE_LIMIT, per_source: int = PASSAGES_PER_SOURCE,
) -> list[EvidenceReferenceSchema]:
    if source_ids is not None:
        selected = set(source_ids)
        visible = set(db.scalars(
            select(Source.id).where(Source.organization_id == organization_id, Source.id.in_(selected))
        ))
        if visible != selected:
            trace("search_scope_rejected", warning=True, organization_id=organization_id,
                  selected_documents=len(selected), visible_documents=len(visible))
            raise NotFoundError("One or more documents are unavailable in this workspace.")

    query = lexical_query(question)
    if query is None:
        trace("keyword_search_finished", organization_id=organization_id, passages=0, reason="no_searchable_terms")
        return []
    vector = SourceChunk.search_vector
    score = func.ts_rank_cd(vector, query)
    ranked = passage_scope(
        select(
            SourceChunk.id.label("chunk_id"),
            score.label("score"),
            func.row_number().over(
                partition_by=SourceChunk.source_id,
                order_by=(score.desc(), SourceChunk.chunk_index),
            ).label("source_rank"),
        ),
        organization_id, source_ids,
    ).where(vector.bool_op("@@")(query)).subquery()
    rows = db.execute(
        select(SourceChunk, Source)
        .join(ranked, ranked.c.chunk_id == SourceChunk.id)
        .join(Source, Source.id == SourceChunk.source_id)
        .where(ranked.c.source_rank <= per_source)
        .order_by(ranked.c.source_rank, ranked.c.score.desc(), SourceChunk.id)
        .limit(limit)
    )
    passages = [serialize_passage(source, chunk) for chunk, source in rows]
    trace("keyword_search_finished", organization_id=organization_id, passages=len(passages),
          selected_documents=len(source_ids) if source_ids is not None else None, limit=limit, per_source=per_source)
    return passages
