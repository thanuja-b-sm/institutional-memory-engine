"""Evaluate local evidence retrieval on synthetic, source-disjoint sets.

Run with a disposable PostgreSQL database whose name ends in _test.
"""

from dataclasses import dataclass
from json import dumps
from math import log2
from statistics import mean, quantiles
from time import perf_counter
from uuid import uuid4

from app.core.config import get_settings
from app.core.database import get_session_factory
from app.models import ExtractionRevision, Organization, Source, SourceChunk
from app.retrieval_index import index_batch
from app.services.local_models import prepare_models
from app.services.local_retrieval import retrieve_evidence

CUT_OFF = 8
LONG_PREFIX = "std " * 370


@dataclass(frozen=True)
class Case:
    query: str
    relevant: tuple[str, ...] = ()
    exact: bool = False


DEVELOPMENT = (
    {
        "motor": "Assembly motor MTR-0019 uses a four-week preventive service interval.",
        "connection": "Connectors must be disengaged when a technician detects overheating in the cabinet.",
        "record": LONG_PREFIX + " The cabinet outage must be entered in the maintenance register.",
        "old": "The former calibration interval was six months and excluded the overnight shift.",
        "new": "The current calibration interval is three months and includes the overnight shift.",
        "gloves": "Staff shall replace torn gloves after handling pallets.",
        "floor": "Keep forklift routes clear of stacked cartons.",
    },
    (
        Case("MTR-0019", ("motor",), exact=True),
        Case("Unplug leads if equipment gets too hot", ("connection",)),
        Case("Where do I log a loss of power?", ("record",)),
        Case("Calibration interval overnight shift", ("old", "new")),
        Case("Swap damaged hand protection", ("gloves",)),
        Case("astronomical spectrometer mirror coating"),
    ),
)

HELD_OUT = (
    {
        "lot": "Lot AX-0045 was detained because the packaging seam leaked.",
        "equipment": "Isolate the electrical supply before servicing the conveyor drive.",
        "custody": LONG_PREFIX + " After sampling, keep the chain of custody form in the laboratory binder.",
        "old": "The former ventilation decision permitted continuous operation with a blocked filter.",
        "new": "The revised ventilation decision requires a shutdown when the filter becomes blocked.",
        "weather": "Outdoor routes close during lightning and reopen after a supervisor checks conditions.",
        "shift": "Day shift handover happens in the northern meeting room.",
        "storage": "A cabinet is available for spare clean labels and blank notebooks.",
    },
    (
        Case("AX-0045", ("lot",), exact=True),
        Case("Switch off power prior to maintaining the belt motor", ("equipment",)),
        Case("Where is specimen transfer paperwork filed?", ("custody",)),
        Case("Ventilation decision blocked filter", ("old", "new")),
        Case("What happens to exterior pathways during thunderstorms?", ("weather",)),
        Case("maritime satellite frequency bands"),
    ),
)


def seed(db, documents):
    org = f"benchmark-{uuid4().hex}"
    db.add(Organization(id=org, slug=org, name="Synthetic retrieval benchmark", metadata_={}))
    db.flush()
    for name, content in documents.items():
        source = Source(id=f"{org}-{name}", organization_id=org, name=name, file_type="TXT", status="completed")
        db.add(source)
        db.flush()
        revision = ExtractionRevision(source_id=source.id, pipeline_version="benchmark")
        db.add(revision)
        db.flush()
        db.add(SourceChunk(source_id=source.id, revision_id=revision.id, content=content, chunk_index=0,
                           locator_kind="line", locator_start=1, locator_end=1, metadata_={"verbatim": True}))
    db.commit()
    return org


def evaluate(db, org, cases, settings, profile, threshold):
    profile_settings = settings.model_copy(update={"retrieval_profile": profile})
    recall, dcg, durations, exact, empty = [], [], [], [], 0
    for case in cases:
        started = perf_counter()
        result, _ = retrieve_evidence(db, org, case.query, None, profile_settings, min_similarity=threshold)
        durations.append((perf_counter() - started) * 1000)
        if not case.relevant:
            empty += bool(result)
            continue
        hits = [entry.document_title in case.relevant for entry in result[:CUT_OFF]]
        recall.append(sum(hits) / len(case.relevant))
        ideal = sum(1 / log2(rank + 2) for rank in range(len(case.relevant)))
        dcg.append(sum(1 / log2(rank + 2) for rank, hit in enumerate(hits) if hit) / ideal)
        if case.exact:
            exact.append(bool(hits and hits[0]))
    return {
        "recall": round(mean(recall), 4), "ndcg": round(mean(dcg), 4),
        "exact": sum(exact), "empty_false_positives": empty,
        "p95_ms": round(quantiles(durations, n=20, method="inclusive")[-1], 1),
    }


def main():
    from urllib.parse import urlparse

    settings = get_settings()
    target = settings.test_database_url.get_secret_value() if settings.test_database_url else ""
    if not urlparse(target).path.endswith("_test"):
        raise SystemExit("Set TEST_DATABASE_URL to a disposable database ending in _test.")
    prepare_models(settings.retrieval_model_cache, rerank=True)
    with get_session_factory(target)() as db:
        organizations = []
        try:
            for documents, _ in (DEVELOPMENT, HELD_OUT):
                org = seed(db, documents)
                organizations.append(org)
                while index_batch(db, settings, org):
                    pass

            development, held_out = organizations
            profiles = ("keyword", "hybrid", "rerank")
            # Warm the CPU models before measuring request latency.
            evaluate(db, development, DEVELOPMENT[1], settings, "rerank", 0.55)
            results = {}
            for profile in profiles:
                dev = {
                    threshold: evaluate(db, development, DEVELOPMENT[1], settings, profile, threshold)
                    for threshold in ((0.60,) if profile == "keyword" else (0.50, 0.55, 0.60, 0.65, 0.70))
                }
                threshold = max(dev, key=lambda value: (
                    dev[value]["exact"], -dev[value]["empty_false_positives"],
                    dev[value]["recall"], dev[value]["ndcg"], value,
                ))
                results[profile] = {
                    "threshold": threshold, "development": dev[threshold],
                    "held_out": evaluate(db, held_out, HELD_OUT[1], settings, profile, threshold),
                }
            print(dumps(results, indent=2))
        finally:
            db.rollback()
            for org in organizations:
                db.delete(db.get(Organization, org))
            db.commit()


if __name__ == "__main__":
    main()
