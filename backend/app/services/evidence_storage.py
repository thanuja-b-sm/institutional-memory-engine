"""Private, immutable evidence objects. Storage keys never contain filenames."""

from base64 import b64encode
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime, timezone
from functools import lru_cache
from hashlib import sha256
import os
from pathlib import Path
import re
from shutil import copyfileobj
from tempfile import NamedTemporaryFile
from typing import BinaryIO, Protocol

from boto3 import client
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from app.core.config import Settings

KEY_PATTERN = re.compile(r"sha256/([0-9a-f]{64})/([0-9a-f]{64})")
BLOCK_BYTES = 1024 * 1024


class StorageError(RuntimeError):
    """A private object operation failed or failed integrity verification."""


@dataclass(frozen=True)
class StoredObject:
    key: str
    modified_at: datetime


class EvidenceStorage(Protocol):
    def publish(self, key: str, path: Path, digest: str, size: int) -> None: ...
    def open(self, key: str) -> BinaryIO: ...
    def objects(self) -> Iterator[StoredObject]: ...
    def delete(self, key: str) -> None: ...


def evidence_key(organization_id: str, digest: str) -> str:
    namespace = sha256(organization_id.encode()).hexdigest()
    return f"sha256/{namespace}/{digest}"


def verified_content(stream: BinaryIO, digest: str, size: int) -> bool:
    digest_state = sha256()
    remaining = size
    while block := stream.read(min(BLOCK_BYTES, remaining + 1)):
        remaining -= len(block)
        if remaining < 0:
            return False
        digest_state.update(block)
    return remaining == 0 and digest_state.hexdigest() == digest


class LocalEvidenceStorage:
    def __init__(self, root: Path) -> None:
        self.root = root.resolve()

    def _path(self, key: str) -> Path:
        if not KEY_PATTERN.fullmatch(key):
            raise StorageError("Invalid storage key.")
        path = self.root / key
        if path.resolve() != path:
            raise StorageError("Evidence path may not contain symbolic links.")
        return path

    def publish(self, key: str, path: Path, digest: str, size: int) -> None:
        target = self._path(key)
        try:
            self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
            target.parent.parent.mkdir(mode=0o700, exist_ok=True)
            target.parent.mkdir(mode=0o700, exist_ok=True)
            # An atomic hard link publishes a closed file without replacing an existing original.
            with NamedTemporaryFile(dir=target.parent, prefix=".incoming-", delete_on_close=False) as staged:
                with path.open("rb") as source:
                    copyfileobj(source, staged, BLOCK_BYTES)
                staged.flush()
                os.fsync(staged.fileno())
                staged.close()
                try:
                    target.hardlink_to(staged.name)
                except FileExistsError:
                    with target.open("rb") as existing:
                        if not verified_content(existing, digest, size):
                            raise StorageError("Stored original failed integrity verification.")
                if os.name == "posix":
                    fd = os.open(target.parent, os.O_RDONLY)
                    try:
                        os.fsync(fd)
                    finally:
                        os.close(fd)
        except OSError as exc:
            raise StorageError("Could not publish the original.") from exc

    def open(self, key: str) -> BinaryIO:
        try:
            return self._path(key).open("rb")
        except OSError as exc:
            raise StorageError("Original is unavailable.") from exc

    def objects(self) -> Iterator[StoredObject]:
        for path in self.root.glob("sha256/*/*"):
            key = path.relative_to(self.root).as_posix()
            if KEY_PATTERN.fullmatch(key) and self._path(key).is_file():
                yield StoredObject(key, datetime.fromtimestamp(path.stat().st_mtime, timezone.utc))

    def delete(self, key: str) -> None:
        try:
            self._path(key).unlink(missing_ok=True)
        except OSError as exc:
            raise StorageError("Could not remove the original.") from exc


class S3EvidenceStorage:
    def __init__(self, bucket: str) -> None:
        self.bucket = bucket
        try:
            self.client = client(
                "s3", config=Config(connect_timeout=5, read_timeout=20, retries={"total_max_attempts": 2}),
            )
        except (BotoCoreError, ClientError) as exc:
            raise StorageError("Could not initialize the private bucket.") from exc

    def publish(self, key: str, path: Path, digest: str, size: int) -> None:
        checksum = b64encode(bytes.fromhex(digest)).decode()
        try:
            with path.open("rb") as source:
                self.client.put_object(
                    Bucket=self.bucket, Key=key, Body=source, ContentLength=size,
                    ContentType="application/octet-stream", IfNoneMatch="*", ChecksumSHA256=checksum,
                )
        except ClientError as exc:
            if exc.response["ResponseMetadata"]["HTTPStatusCode"] != 412:
                raise StorageError("Could not publish the original.") from exc
            with self.open(key) as existing:
                if not verified_content(existing, digest, size):
                    raise StorageError("Stored original failed integrity verification.")
        except (BotoCoreError, OSError) as exc:
            raise StorageError("Could not publish the original.") from exc

    def open(self, key: str) -> BinaryIO:
        try:
            return self.client.get_object(Bucket=self.bucket, Key=key)["Body"]
        except (BotoCoreError, ClientError) as exc:
            raise StorageError("Original is unavailable.") from exc

    def objects(self) -> Iterator[StoredObject]:
        pages = self.client.get_paginator("list_objects_v2")
        for page in pages.paginate(Bucket=self.bucket, Prefix="sha256/"):
            for item in page.get("Contents", []):
                if KEY_PATTERN.fullmatch(item["Key"]):
                    yield StoredObject(item["Key"], item["LastModified"])

    def delete(self, key: str) -> None:
        self.client.delete_object(Bucket=self.bucket, Key=key)


@lru_cache(maxsize=4)
def _storage(mode: str, directory: Path, bucket: str | None) -> EvidenceStorage:
    if mode == "s3" and bucket:
        return S3EvidenceStorage(bucket)
    return LocalEvidenceStorage(directory)


def evidence_storage(settings: Settings) -> EvidenceStorage:
    return _storage(settings.evidence_storage, settings.evidence_directory, settings.evidence_s3_bucket)
