"""Hybrid search and optional cross-encoder reranking for decision evidence."""

from collections import Counter
from itertools import islice
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.request_trace import trace
from app.models import PassageEmbedding, Source, SourceChunk
from app.schemas.memory import EvidenceReferenceSchema
from app.services.evidence_search import PASSAGE_LIMIT, PASSAGES_PER_SOURCE, find_passages, passage_scope
from app.services.local_models import EMBEDDING_PROFILE, embedding_model, reranker
from app.services.memory_repository import serialize_passage

CANDIDATE_LIMIT = 40
RERANK_LIMIT = 20
RRF_K = 60
MIN_SIMILARITY = 0.55
RetrievalStatus = Literal["keyword", "indexing", "hybrid"]


def _dense(
    db: Session, organization_id: str, source_ids: list[str] | None, vector, min_similarity: float,
) -> list[tuple[EvidenceReferenceSchema, str]]:
    distance = PassageEmbedding.embedding.cosine_distance(vector)
    windows = passage_scope(
        select(
            SourceChunk.id.label("passage_id"), distance.label("distance"),
            PassageEmbedding.start_offset, PassageEmbedding.end_offset,
        ), organization_id, source_ids,
    ).join(PassageEmbedding, (
        (PassageEmbedding.passage_id == SourceChunk.id) & (PassageEmbedding.profile == EMBEDDING_PROFILE)
    )).where(distance <= 1 - min_similarity).ext(distinct_on(SourceChunk.id)).order_by(
        SourceChunk.id, distance, PassageEmbedding.window_index,
    ).subquery()
    rows = db.execute(
        select(Source, SourceChunk, windows.c.start_offset, windows.c.end_offset).select_from(windows)
        .join(SourceChunk, SourceChunk.id == windows.c.passage_id)
        .join(Source, Source.id == SourceChunk.source_id)
        .order_by(windows.c.distance, SourceChunk.id).limit(CANDIDATE_LIMIT)
    )
    return [(serialize_passage(source, passage), passage.content[start:end]) for source, passage, start, end in rows]


def _diversify(items: list[EvidenceReferenceSchema]) -> list[EvidenceReferenceSchema]:
    count: Counter[str] = Counter()
    result = []
    for item in items:
        if count[item.source_id] < PASSAGES_PER_SOURCE:
            result.append(item)
            count[item.source_id] += 1
        if len(result) == PASSAGE_LIMIT:
            break
    return result


def retrieve_evidence(
    db: Session, organization_id: str, question: str, source_ids: list[str] | None,
    settings: Settings, *, min_similarity: float = MIN_SIMILARITY, semantic_question: str | None = None,
) -> tuple[list[EvidenceReferenceSchema], RetrievalStatus]:
    profile = settings.retrieval_profile
    semantic_question = semantic_question or question
    semantic = profile != "keyword" and any(character.isalnum() for character in question)
    lexical = find_passages(
        db, organization_id=organization_id, question=question, source_ids=source_ids,
        limit=CANDIDATE_LIMIT if semantic else PASSAGE_LIMIT, per_source=6 if semantic else PASSAGES_PER_SOURCE,
    )
    if not semantic:
        return lexical, "keyword"

    indexed = select(PassageEmbedding.passage_id).where(
        PassageEmbedding.profile == EMBEDDING_PROFILE, PassageEmbedding.passage_id == SourceChunk.id,
    ).exists()
    eligible = passage_scope(select(SourceChunk.id), organization_id, source_ids)
    index_status = db.execute(select(
        eligible.where(indexed).exists(), eligible.where(~indexed).exists(),
    )).one()
    has_vectors, indexing = index_status
    if not has_vectors:
        return _diversify(lexical), "indexing" if indexing else "hybrid"

    try:
        vector = next(iter(embedding_model(settings.retrieval_model_cache).query_embed(
            "Represent this sentence for searching relevant passages: " + semantic_question[:1000],
        )))
    except Exception as error:
        trace("local_retrieval_fallback", warning=True, stage="embedding", error_type=type(error).__name__)
        return _diversify(lexical), "indexing" if indexing else "keyword"

    dense = _dense(db, organization_id, source_ids, vector, min_similarity)
    candidates = {item.id: item for item in lexical}
    candidates.update((item.id, item) for item, _ in dense)
    scores: Counter[str] = Counter()
    for ranking in (lexical, [item for item, _ in dense]):
        for rank, item in enumerate(ranking, start=1):
            scores[item.id] += 1 / (RRF_K + rank)
    ranked_ids = sorted(candidates, key=lambda item_id: (-scores[item_id], item_id))
    if profile == "rerank" and ranked_ids:
        try:
            sample = list(islice(ranked_ids, RERANK_LIMIT))
            windows = {item.id: window for item, window in dense}
            grades = reranker(settings.retrieval_model_cache).rerank(
                semantic_question[:1000], [windows.get(item_id, candidates[item_id].excerpt) for item_id in sample],
                batch_size=8,
            )
            pairs = list(zip(sample, grades, strict=True))
            ranked_ids[:len(sample)] = [item_id for item_id, _ in sorted(pairs, key=lambda pair: -pair[1])]
        except Exception as error:
            trace("local_retrieval_fallback", warning=True, stage="reranking", error_type=type(error).__name__)
    return _diversify([candidates[item_id] for item_id in ranked_ids]), "indexing" if indexing else "hybrid"
