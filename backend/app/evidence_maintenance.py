"""Migrate legacy originals and report or remove unreferenced private objects."""

from argparse import ArgumentParser
from datetime import timedelta
from io import BytesIO

from sqlalchemy import select

from app.core.config import get_settings
from app.core.database import get_session_factory
from app.models.base import utc_now
from app.models.source import EvidenceArtifact, Source, SourceOriginal
from app.services.evidence_storage import StorageError, evidence_key, evidence_storage, verified_content
from app.services.source_ingestion import lock_original, staged_original


def migrate_originals(*, drop_verified_copies: bool = False) -> int:
    storage = evidence_storage(get_settings())
    factory = get_session_factory()
    count = 0
    last_id = ""
    while True:
        with factory.begin() as db:
            source_ids = list(db.scalars(
                select(SourceOriginal.source_id).where(SourceOriginal.source_id > last_id)
                .order_by(SourceOriginal.source_id).limit(100),
            ))
        if not source_ids:
            return count
        last_id = source_ids[-1]
        for source_id in source_ids:
            with factory.begin() as db:
                source, original = db.execute(
                    select(Source, SourceOriginal).join(SourceOriginal).where(Source.id == source_id),
                ).one()
                with staged_original(BytesIO(original.content), len(original.content)) as (path, digest, size):
                    if source.checksum_sha256 and digest != source.checksum_sha256:
                        raise StorageError(f"Legacy checksum mismatch for {source_id}.")
                    key = evidence_key(source.organization_id, digest)
                    lock_original(db, key)
                    artifact = db.get(EvidenceArtifact, source_id)
                    storage.publish(key, path, digest, size)
                    with storage.open(key) as content:
                        if not verified_content(content, digest, size):
                            raise StorageError(f"Verification failed for {source_id}.")
                    if not artifact:
                        db.add(EvidenceArtifact(
                            source_id=source_id, organization_id=source.organization_id, sha256=digest,
                            storage_key=key, byte_count=size, filename=source.original_filename or source.name,
                            media_type=source.mime_type or "application/octet-stream",
                        ))
                    elif (artifact.storage_key, artifact.sha256, artifact.byte_count) != (key, digest, size):
                        raise StorageError(f"Artifact metadata mismatch for {source_id}.")
                    if drop_verified_copies:
                        db.delete(original)
                count += 1


def orphaned_originals(*, delete: bool = False) -> int:
    storage = evidence_storage(get_settings())
    factory = get_session_factory()
    cutoff = utc_now() - timedelta(hours=24)
    count = 0
    for item in storage.objects():
        if item.modified_at >= cutoff:
            continue
        with factory.begin() as db:
            lock_original(db, item.key)
            if db.scalar(select(EvidenceArtifact.source_id).where(EvidenceArtifact.storage_key == item.key)):
                continue
            if delete:
                storage.delete(item.key)
            count += 1
    return count


def main() -> None:
    parser = ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    migrate = commands.add_parser("migrate")
    migrate.add_argument("--drop-verified-copies", action="store_true")
    sweep = commands.add_parser("orphans")
    sweep.add_argument("--delete", action="store_true")
    args = parser.parse_args()
    if args.command == "migrate":
        count = migrate_originals(drop_verified_copies=args.drop_verified_copies)
        print(f"Verified {count} legacy originals.")
    else:
        count = orphaned_originals(delete=args.delete)
        print(f"{'Removed' if args.delete else 'Found'} {count} unreferenced originals.")


if __name__ == "__main__":
    main()
