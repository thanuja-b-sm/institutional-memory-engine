"""Pinned, CPU-only inference for retrieval. Artifact downloads are explicit."""

from functools import lru_cache
from pathlib import Path

EMBED_REVISION = "aa8f8b060edb00e03bfdd08813a2949946c8ba55"
RERANK_REVISION = "a09144355adeed5f58c8ed011d209bf8ee5a1fec"
EMBED_REPOSITORY = "Qdrant/bge-small-en-v1.5-onnx-Q"
RERANK_REPOSITORY = "Xenova/ms-marco-MiniLM-L-6-v2"
EMBEDDING_PROFILE = f"bge-small-en-v1.5:{EMBED_REVISION}:350-48-v1"
WINDOW_TOKENS = 350
WINDOW_OVERLAP = 48


def prepare_models(cache: Path, *, rerank: bool = False) -> None:
    _artifact(cache, download=True)
    if rerank:
        _artifact(cache, rerank=True, download=True)


def _artifact(cache: Path, *, rerank: bool = False, download: bool = False) -> str:
    from huggingface_hub import snapshot_download

    repo = RERANK_REPOSITORY if rerank else EMBED_REPOSITORY
    revision = RERANK_REVISION if rerank else EMBED_REVISION
    model = "onnx/model.onnx" if rerank else "model_optimized.onnx"
    directory = snapshot_download(
        repo, revision=revision, cache_dir=cache, local_files_only=not download,
        allow_patterns=[model, "config.json", "tokenizer.json", "tokenizer_config.json",
                        "special_tokens_map.json", "vocab.txt"],
    )
    if not (Path(directory) / model).is_file():
        raise FileNotFoundError("Prepare the pinned retrieval model before running semantic search.")
    return directory


@lru_cache(maxsize=2)
def embedding_model(cache: Path):
    from fastembed import TextEmbedding

    return TextEmbedding(
        model_name="BAAI/bge-small-en-v1.5", threads=2, providers=["CPUExecutionProvider"],
        specific_model_path=_artifact(cache), local_files_only=True,
    )


@lru_cache(maxsize=2)
def tokenizer(cache: Path):
    from tokenizers import Tokenizer

    model_tokenizer = Tokenizer.from_file(str(Path(_artifact(cache)) / "tokenizer.json"))
    model_tokenizer.no_padding()
    model_tokenizer.no_truncation()
    return model_tokenizer


def passage_windows(cache: Path, text: str):
    tokens = tokenizer(cache).encode(text, add_special_tokens=False).offsets
    begin = 0
    while begin < len(tokens):
        end = min(begin + WINDOW_TOKENS, len(tokens))
        yield tokens[begin][0], tokens[end - 1][1]
        if end == len(tokens):
            break
        begin = end - WINDOW_OVERLAP


@lru_cache(maxsize=2)
def reranker(cache: Path):
    from fastembed.rerank.cross_encoder import TextCrossEncoder

    return TextCrossEncoder(
        model_name=RERANK_REPOSITORY, threads=2, providers=["CPUExecutionProvider"],
        specific_model_path=_artifact(cache, rerank=True), local_files_only=True,
    )
