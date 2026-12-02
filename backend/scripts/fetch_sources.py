"""Download and SHA-256 verify authoritative NASA public source documents into data/raw_sources/."""

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sys
from urllib.parse import urlparse

import httpx

REPO_ROOT = Path(__file__).resolve().parents[2]
REGISTRY_PATH = REPO_ROOT / "data" / "source_registry" / "space_shuttle_sources.json"
RAW_SOURCES_DIR = REPO_ROOT / "data" / "raw_sources"
RECEIPTS_PATH = RAW_SOURCES_DIR / "retrieval_receipts.json"

ALLOWED_HOSTS = {"www.nasa.gov", "nasa.gov"}


def fetch_all_sources(*, force: bool = False) -> dict[str, dict[str, object]]:
    """Fetch official source URLs cleanly, compute SHA-256, and record UTC retrieval metadata."""
    registry = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
    RAW_SOURCES_DIR.mkdir(parents=True, exist_ok=True)

    existing_receipts: dict[str, dict[str, object]] = {}
    if RECEIPTS_PATH.exists():
        existing_receipts = json.loads(RECEIPTS_PATH.read_text(encoding="utf-8"))

    receipts: dict[str, dict[str, object]] = {}
    headers = {
        "User-Agent": "InstitutionalMemoryEngine-ResearchFetcher/1.0 (+public-record-study)"
    }

    with httpx.Client(
        timeout=httpx.Timeout(120.0, connect=20.0),
        follow_redirects=True,
        headers=headers,
    ) as client:
        for src in registry["sources"]:
            src_id = src["id"]
            url = src["official_url"]
            parsed = urlparse(url)
            if parsed.scheme != "https" or parsed.netloc.lower() not in ALLOWED_HOSTS:
                raise RuntimeError(
                    f"Refusing non-official URL for {src_id}: {url}"
                )

            target_path = RAW_SOURCES_DIR / src["filename"]
            if (
                not force
                and target_path.exists()
                and target_path.stat().st_size > 0
                and src_id in existing_receipts
            ):
                data = target_path.read_bytes()
                sha256 = hashlib.sha256(data).hexdigest()
                if sha256 == existing_receipts[src_id].get("checksum_sha256"):
                    print(f"[CACHE] {src_id}: {target_path.name} ({len(data)} bytes, sha256={sha256[:12]}...)")
                    receipts[src_id] = existing_receipts[src_id]
                    continue

            print(f"[FETCH] {src_id}: {url}")
            response = client.get(url)
            if response.status_code != 200:
                raise RuntimeError(
                    f"Failed to download {src_id} from {url}: HTTP {response.status_code}"
                )

            final_host = urlparse(str(response.url)).netloc.lower()
            if final_host not in ALLOWED_HOSTS:
                raise RuntimeError(
                    f"Redirect left official host allowlist for {src_id}: {response.url}"
                )

            content = response.content
            if not content:
                raise RuntimeError(f"Empty response body received for {src_id}: {url}")

            if src["file_type"] == "PDF" and not content.startswith(b"%PDF"):
                raise RuntimeError(
                    f"Expected PDF header for {src_id}, received {content[:24]!r}"
                )

            target_path.write_bytes(content)
            sha256 = hashlib.sha256(content).hexdigest()
            retrieved_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
            receipts[src_id] = {
                "source_id": src_id,
                "official_url": url,
                "resolved_url": str(response.url),
                "filename": src["filename"],
                "file_size_bytes": len(content),
                "checksum_sha256": sha256,
                "retrieved_at": retrieved_at,
                "content_type": response.headers.get("content-type", src["mime_type"]),
            }
            print(
                f"[OK]    {src_id}: {len(content)} bytes, sha256={sha256}, retrieved_at={retrieved_at}"
            )

    RECEIPTS_PATH.write_text(json.dumps(receipts, indent=2), encoding="utf-8")
    return receipts


if __name__ == "__main__":
    force_flag = "--force" in sys.argv[1:]
    fetch_all_sources(force=force_flag)
