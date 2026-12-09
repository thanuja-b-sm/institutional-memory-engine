"""Gemini SDK contract checks without a provider credential."""

from datetime import timedelta
from types import SimpleNamespace

from google.genai import errors, types
from pydantic import SecretStr
import pytest

from app.core.config import Settings
from app.models.base import utc_now
from app.schemas.review_assistance import ComparisonContext, Preview
from app.services import gemini_comparison


@pytest.fixture
def config():
    settings = Settings(_env_file=None, gemini_api_key=SecretStr("fake-test-key"))
    preview = Preview(
        request_id="synthetic-preview", model=settings.gemini_model, expires_at=utc_now() + timedelta(minutes=1),
        context=ComparisonContext(title="Example", rationale="Example", assumptions="", scope="Example"),
        passages=[],
    )
    return settings, preview


def fake_client(monkeypatch, generate):
    class Client:
        def __init__(self, **kwargs):
            assert kwargs["api_key"] == "fake-test-key"
            assert kwargs["vertexai"] is False
            assert kwargs["http_options"].retry_options.attempts == 1
            self.models = SimpleNamespace(generate_content=generate)

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

    monkeypatch.setattr(gemini_comparison.genai, "Client", Client)


def test_sdk_accepts_structured_insufficient_evidence(monkeypatch, config):
    def generate(**kwargs):
        assert kwargs["contents"] == '{"synthetic": true}'
        assert kwargs["model"] == config[0].gemini_model
        assert kwargs["config"].response_mime_type == "application/json"
        assert kwargs["config"].response_json_schema and not kwargs["config"].tools
        return types.GenerateContentResponse(candidates=[
            types.Candidate(
                finish_reason=types.FinishReason.STOP,
                content=types.Content(parts=[
                    types.Part(text='{"status":"insufficient_evidence","findings":[],"gaps":["Any later evidence?"]}'),
                ]),
            ),
        ])

    fake_client(monkeypatch, generate)
    answer = gemini_comparison.call_gemini(*config, '{"synthetic": true}')
    assert answer.status == "insufficient_evidence" and answer.gaps == ["Any later evidence?"]


@pytest.mark.parametrize(
    ("code", "details", "provider_message", "expected", "message"),
    [(400, [{"reason": "API_KEY_INVALID"}], "provider diagnostics", 503, "rejected the server API key"),
     (403, [], "The Gemini API free tier is not available for this project.", 503, "requires billing"),
     (429, [], "provider diagnostics", 429, "quota"), (504, [], "provider diagnostics", 504, "timed out")],
)
def test_sdk_provider_failures_are_safe(monkeypatch, config, code, details, provider_message, expected, message):
    def generate(**kwargs):
        raise errors.APIError(code, {"error": {"message": provider_message, "details": details}})

    fake_client(monkeypatch, generate)
    with pytest.raises(gemini_comparison.ComparisonError, match=message) as raised:
        gemini_comparison.call_gemini(*config, '{"synthetic": true}')
    assert raised.value.status == expected
    assert "provider diagnostics" not in str(raised.value)


def test_sdk_reports_truncation_even_if_partial_text_is_valid_json(monkeypatch, config):
    def generate(**kwargs):
        schema = kwargs["config"].response_json_schema
        assert "maxItems" not in schema["properties"]["findings"]
        return types.GenerateContentResponse(candidates=[
            types.Candidate(
                finish_reason=types.FinishReason.MAX_TOKENS,
                content=types.Content(parts=[types.Part(text='{"status":"insufficient_evidence","findings":[],"gaps":["Gap"]}')]),
            ),
        ])

    fake_client(monkeypatch, generate)
    with pytest.raises(gemini_comparison.ComparisonError) as raised:
        gemini_comparison.call_gemini(*config, '{"synthetic": true}')
    assert raised.value.code == "output_limit"
