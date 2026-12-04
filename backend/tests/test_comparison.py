import json

import httpx
import pytest
from pydantic import ValidationError

from app.schemas.comparison import DraftComparison
from app.schemas.memory import EvidenceReferenceSchema
from app.services.gemini_comparison import request_comparison


def test_gemini_sends_only_the_question_and_candidate_passages(monkeypatch):
    passage = EvidenceReferenceSchema(
        id="p", source_id="S", source_chunk_id=42, document_code="S",
        document_title="Review notes", excerpt="The review recommended a rollback.",
        captured_at="2026-12-03",
    )
    stages = [
        {"stage": "recommended", "claim": "The review recommended a rollback.", "chunkIds": [42]},
        {"stage": "implemented", "claim": None, "chunkIds": []},
        {"stage": "later_finding", "claim": None, "chunkIds": []},
    ]

    def handle(request):
        body = json.loads(request.content)
        assert request.url.path.endswith(":generateContent")
        assert request.headers["x-goog-api-key"] == "test-key"
        assert not request.url.query
        assert body["generationConfig"]["responseMimeType"] == "application/json"
        assert "stages" in body["generationConfig"]["responseJsonSchema"]["properties"]
        sent = json.loads(body["contents"][0]["parts"][0]["text"])
        assert sent["question"] == "What was recommended?"
        assert sent["passages"][0]["chunkId"] == 42
        assert sent["passages"][0]["text"] == passage.excerpt
        assert "sourceId" not in sent["passages"][0]
        assert "tools" not in body
        return httpx.Response(200, json={"candidates": [{
            "finishReason": "STOP",
            "content": {"parts": [{"text": json.dumps({"outcome": "insufficient_evidence", "stages": stages})}]},
        }]})

    with httpx.Client(transport=httpx.MockTransport(handle)) as provider:
        monkeypatch.setattr(httpx, "post", provider.post)
        answer = request_comparison("test-key", "gemini-3.8-flash", "What was recommended?", [passage])
    assert answer.stages[0].chunk_ids == [42]


def test_draft_output_rejects_duplicate_stages_and_uncited_claims():
    duplicate = {"stage": "recommended", "claim": "Uncited", "chunkIds": []}
    with pytest.raises(ValidationError, match="Each claim needs a citation"):
        DraftComparison.model_validate({"outcome": "comparison", "stages": [duplicate] * 3})
    duplicate["chunkIds"] = [1]
    with pytest.raises(ValidationError, match="exactly once"):
        DraftComparison.model_validate({"outcome": "comparison", "stages": [duplicate] * 3})
