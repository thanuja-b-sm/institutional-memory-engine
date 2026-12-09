"""Prepare local model artifacts or maintain the derived passage index."""

import argparse
import logging
from time import sleep

from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_engine
from app.models import PassageEmbedding, SourceChunk
from app.services.evidence_search import passage_scope
from app.services.local_models import EMBEDDING_PROFILE, embedding_model, passage_windows, prepare_models

BATCH_SIZE = 32
WORKER_LOCK = 831672901


def missing_embeddings():
    return ~select(PassageEmbedding.passage_id).where(
        PassageEmbedding.profile == EMBEDDING_PROFILE, PassageEmbedding.passage_id == SourceChunk.id,
    ).exists()


def index_batch(db: Session, settings: Settings, organization_id: str | None = None) -> int:
    query = passage_scope(
        select(SourceChunk.id, SourceChunk.content), organization_id, None,
    ).where(missing_embeddings()).order_by(SourceChunk.id).limit(BATCH_SIZE)
    passages = db.execute(query).all()
    db.commit()
    if not passages:
        return 0

    pieces = []
    for passage_id, content in passages:
        for index, (start, end) in enumerate(passage_windows(settings.retrieval_model_cache, content)):
            pieces.append((passage_id, index, start, end, content[start:end]))
    if not pieces or {piece[0] for piece in pieces} != {row[0] for row in passages}:
        raise ValueError("A searchable passage could not be divided into token windows.")
    vectors = list(embedding_model(settings.retrieval_model_cache).passage_embed(
        (piece[4] for piece in pieces), batch_size=BATCH_SIZE,
    ))

    present = set(db.scalars(
        select(SourceChunk.id).where(SourceChunk.id.in_([row[0] for row in passages]))
        .with_for_update(read=True, key_share=True)
    ))
    values = [{
        "passage_id": passage_id, "window_index": index, "profile": EMBEDDING_PROFILE,
        "start_offset": start, "end_offset": end, "embedding": vector,
    } for (passage_id, index, start, end, _), vector in zip(pieces, vectors, strict=True)
        if passage_id in present]
    if values:
        db.execute(insert(PassageEmbedding).on_conflict_do_nothing(), values)
    db.commit()
    return len(passages)


def index_available(settings: Settings, *, watch: bool, interval: int) -> None:
    logger = logging.getLogger(__name__)
    with get_engine().connect() as lease:
        if not lease.scalar(text("SELECT pg_try_advisory_lock(:lock)"), {"lock": WORKER_LOCK}):
            logger.info("A retrieval index worker is already running.")
            return
        lease.commit()
        try:
            with Session(get_engine()) as db:
                while True:
                    count = index_batch(db, settings)
                    if count:
                        logger.info("Indexed %s passages.", count)
                    elif watch:
                        sleep(interval)
                    else:
                        break
        finally:
            lease.execute(text("SELECT pg_advisory_unlock(:lock)"), {"lock": WORKER_LOCK})
            lease.commit()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    model_args = commands.add_parser("prepare")
    model_args.add_argument("--rerank", action="store_true")
    index_args = commands.add_parser("index")
    index_args.add_argument("--watch", action="store_true")
    index_args.add_argument("--interval", type=int, default=10, choices=range(1, 61), metavar="1-60")
    args = parser.parse_args()
    settings = get_settings()
    logging.basicConfig(level=logging.INFO)
    if args.command == "prepare":
        prepare_models(settings.retrieval_model_cache, rerank=args.rerank)
    else:
        index_available(settings, watch=args.watch, interval=args.interval)


if __name__ == "__main__":
    main()
