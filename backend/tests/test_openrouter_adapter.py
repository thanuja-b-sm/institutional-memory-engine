"""OpenRouter request, retry, and safe error mapping checks."""

from email.message import Message
from io import BytesIO
import json
from urllib.error import HTTPError

from pydantic import BaseModel, Field, SecretStr
import pytest

from app.core.config import Settings
from app.services import gemini_comparison


class AdapterAnswer(BaseModel):
    value: str


class FakeResponse:
    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self):
        return json.dumps({
            "model": "backup/first",
            "choices": [{"finish_reason": "stop", "message": {"content": '{"value":"ok"}'}}],
        }).encode()


def settings(**overrides):
    return Settings(
        _env_file=None, llm_provider="openrouter", openrouter_api_key=SecretStr("test-key"),
        **overrides,
    )


def test_openrouter_requests_schema_and_optional_model_fallback(monkeypatch):
    captured = {}

    def open_request(request, timeout):
        captured["body"] = json.loads(request.data)
        captured["authorization"] = request.get_header("Authorization")
        captured["timeout"] = timeout
        return FakeResponse()

    monkeypatch.setattr(gemini_comparison, "urlopen", open_request)
    monkeypatch.setattr(gemini_comparison.time, "sleep", lambda _delay: None)

    result = gemini_comparison.generate_structured(
        settings(openrouter_fallback_models="backup/first, backup/second"), "primary/model",
        '{"input":true}', "Return a value.", AdapterAnswer,
    )

    assert result.value == "ok"
    assert result._provider_model == "backup/first"
    assert captured["authorization"] == "Bearer test-key"
    assert captured["timeout"] == 25
    assert captured["body"]["models"] == ["primary/model", "backup/first", "backup/second"]
    assert captured["body"]["response_format"]["type"] == "json_schema"
    assert captured["body"]["response_format"]["json_schema"]["strict"] is True
    assert captured["body"]["response_format"]["json_schema"]["schema"]["additionalProperties"] is False
    assert captured["body"]["provider"]["require_parameters"] is True


def test_openrouter_uses_simple_wire_schema_and_still_enforces_runtime_limits(monkeypatch):
    class BoundedAnswer(BaseModel):
        values: list[str] = Field(max_length=1)

    class ExcessValues(FakeResponse):
        def read(self):
            return json.dumps({
                "choices": [{"finish_reason": "stop", "message": {"content": '{"values":["a","b"]}'}}],
            }).encode()

    def open_request(request, timeout):
        wire_schema = json.loads(request.data)["response_format"]["json_schema"]["schema"]
        assert wire_schema["properties"]["values"]["items"] == {"type": "string"}
        assert "maxItems" not in wire_schema["properties"]["values"]
        return ExcessValues()

    monkeypatch.setattr(gemini_comparison, "urlopen", open_request)
    with pytest.raises(gemini_comparison.ComparisonError) as raised:
        gemini_comparison.generate_structured(
            settings(), "primary/model", "{}", "Return JSON.", BoundedAnswer,
        )
    assert raised.value.code == "output_invalid"


@pytest.mark.parametrize(
    ("envelope", "expected_code"),
    [
        ({"choices": [{"finish_reason": "length", "message": {"content": '{"value":"a"}'}}]}, "output_limit"),
        ({"error": {"code": 429, "message": "private upstream detail"}}, "provider_rate_limit"),
    ],
)
def test_openrouter_rejects_incomplete_or_error_envelopes(monkeypatch, envelope, expected_code):
    class ProviderResponse(FakeResponse):
        def read(self):
            return json.dumps(envelope).encode()

    monkeypatch.setattr(gemini_comparison, "urlopen", lambda *_args, **_kwargs: ProviderResponse())
    with pytest.raises(gemini_comparison.ComparisonError) as raised:
        gemini_comparison.generate_structured(
            settings(), "primary/model", "{}", "Return JSON.", AdapterAnswer,
        )
    assert raised.value.code == expected_code
    assert "private upstream detail" not in raised.value.message


@pytest.mark.parametrize(
    ("status", "expected_status", "expected_message"),
    [
        (400, 502, "rejected the request"),
        (401, 503, "rejected the server API key"),
        (429, 429, "rate limit or quota"),
        (503, 503, "temporarily unavailable"),
        (504, 504, "timed out"),
    ],
)
def test_openrouter_errors_are_classified_and_transient_statuses_retry(
    monkeypatch, status, expected_status, expected_message,
):
    calls = []
    delays = []

    def fail_request(_request, timeout):
        calls.append(timeout)
        headers = Message()
        headers["x-openrouter-request-id"] = "safe-test-id"
        raise HTTPError("https://openrouter.ai/api/v1/chat/completions", status, "provider detail", headers, None)

    monkeypatch.setattr(gemini_comparison, "urlopen", fail_request)
    monkeypatch.setattr(gemini_comparison.time, "sleep", delays.append)

    with pytest.raises(gemini_comparison.ComparisonError, match=expected_message) as raised:
        gemini_comparison.generate_structured(
            settings(), "primary/model", "{}", "Return JSON.", AdapterAnswer,
        )

    assert raised.value.status == expected_status
    assert "provider detail" not in str(raised.value)
    if status in gemini_comparison.OPENROUTER_RETRY_STATUSES:
        assert len(calls) == 2
        assert delays == [0.5]
    else:
        assert len(calls) == 1
        assert delays == []


def test_openrouter_retries_transient_failure_then_succeeds(monkeypatch):
    calls = 0
    delays = []

    def fail_once(request, timeout):
        nonlocal calls
        calls += 1
        if calls == 1:
            raise HTTPError(request.full_url, 503, "temporary", Message(), None)
        return FakeResponse()

    monkeypatch.setattr(gemini_comparison, "urlopen", fail_once)
    monkeypatch.setattr(gemini_comparison.time, "sleep", delays.append)

    result = gemini_comparison.generate_structured(
        settings(), "primary/model", "{}", "Return JSON.", AdapterAnswer,
    )

    assert result.value == "ok"
    assert calls == 2
    assert delays == [0.5]


def make_openrouter_error(*, limit_source=None, reason=None, retry_after=None):
    headers = Message()
    if retry_after is not None:
        headers["Retry-After"] = str(retry_after)
    error = {"code": 402, "message": "Private provider detail"}
    metadata = {key: value for key, value in {"limit_source": limit_source, "reason": reason}.items() if value}
    if metadata:
        error["metadata"] = metadata
    return HTTPError(
        "https://openrouter.ai/api/v1/chat/completions", 402, "Payment Required", headers,
        BytesIO(json.dumps({"error": error}).encode()),
    )


@pytest.mark.parametrize(
    ("limit_source", "expected_message"),
    [
        ("openrouter_key_limit", "API key limit cannot cover this request"),
        ("openrouter_credits", "account balance cannot cover this request"),
    ],
)
def test_openrouter_402_reports_the_matching_budget(limit_source, expected_message, monkeypatch):
    calls = []

    def fail_request(_request, timeout):
        calls.append(timeout)
        raise make_openrouter_error(limit_source=limit_source)

    monkeypatch.setattr(gemini_comparison, "urlopen", fail_request)

    with pytest.raises(gemini_comparison.ComparisonError, match=expected_message) as raised:
        gemini_comparison.generate_structured(
            settings(), "primary/model", "{}", "Return JSON.", AdapterAnswer,
        )

    assert raised.value.status == 402
    assert "Private provider detail" not in str(raised.value)
    assert calls == [25]


def test_openrouter_retries_inflight_budget_after_retry_after(monkeypatch):
    calls = 0
    delays = []

    def fail_once(request, timeout):
        nonlocal calls
        calls += 1
        if calls == 1:
            raise make_openrouter_error(reason="in_flight_budget_exhausted", retry_after=3)
        return FakeResponse()

    monkeypatch.setattr(gemini_comparison, "urlopen", fail_once)
    monkeypatch.setattr(gemini_comparison.time, "sleep", delays.append)

    result = gemini_comparison.generate_structured(
        settings(), "primary/model", "{}", "Return JSON.", AdapterAnswer,
    )

    assert result.value == "ok"
    assert calls == 2
    assert delays == [3]


def test_openrouter_reports_inflight_budget_if_retry_still_fails(monkeypatch):
    delays = []

    def fail_request(_request, timeout):
        raise make_openrouter_error(limit_source="openrouter_in_flight_budget", retry_after=2)

    monkeypatch.setattr(gemini_comparison, "urlopen", fail_request)
    monkeypatch.setattr(gemini_comparison.time, "sleep", delays.append)

    with pytest.raises(gemini_comparison.ComparisonError, match="too many paid requests in progress") as raised:
        gemini_comparison.generate_structured(
            settings(), "primary/model", "{}", "Return JSON.", AdapterAnswer,
        )

    assert raised.value.status == 429
    assert delays == [2]
