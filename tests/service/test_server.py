import json

import pytest

from best_input_method.baseline import (
    BaselineRuntime,
    BaselineAdapter,
    BaselineResult,
    MockBaselineAdapter,
)
from best_input_method.core.models import Candidate
from best_input_method.lexicon import EnglishLexicon
from best_input_method.service import server as service_server
from best_input_method.service.server import EngineService, encode_json


class MultiCandidateBaselineAdapter(BaselineAdapter):
    def decode_pinyin(self, raw: str) -> BaselineResult:
        return BaselineResult(
            raw=raw,
            candidates=[
                Candidate(text="你"),
                Candidate(text="呢"),
            ],
            latency_ms=0.0,
        )


class RaisingBaselineAdapter(BaselineAdapter):
    def decode_pinyin(self, raw: str) -> BaselineResult:
        raise RuntimeError("baseline failed")


class PartiallyFailingBaselineAdapter(BaselineAdapter):
    def decode_pinyin(self, raw: str) -> BaselineResult:
        if raw == "huichao":
            raise RuntimeError("rime segment timed out")

        return MockBaselineAdapter().decode_pinyin(raw)


class RaisingRewriteProvider:
    def __call__(self, text: str) -> list[str]:
        raise RuntimeError("rewrite failed")


def test_health_returns_ok():
    service = EngineService.for_test()

    status, payload = service.handle("GET", "/health", b"")

    assert status == 200
    assert payload["status"] == "ok"
    assert payload["baseline"] == "mock"


def test_service_can_be_created_from_selected_baseline_runtime():
    runtime = BaselineRuntime(
        adapter=MockBaselineAdapter(),
        name="rime",
        status="Rime baseline connected.",
    )
    service = EngineService.from_runtime(runtime=runtime)

    status, payload = service.handle("GET", "/health", b"")

    assert status == 200
    assert payload["baseline"] == "rime"


def test_decode_uses_composition_engine():
    service = EngineService.for_test(
        baseline=MockBaselineAdapter(),
        lexicon=EnglishLexicon.default(),
    )
    body = json.dumps({"raw": "wozaixie code review"}).encode()

    status, payload = service.handle("POST", "/decode", body)

    assert status == 200
    assert set(payload) == {"candidates", "latency_ms", "status"}
    assert payload["status"] == "ok"
    candidate = payload["candidates"][0]
    assert set(candidate) == {"text", "source", "score", "spans", "score_parts"}
    assert candidate["text"] == "我在写 code review"
    span = candidate["spans"][0]
    assert set(span) == {"raw", "start", "end", "kind", "candidates", "protected"}


def test_decode_rejects_invalid_max_candidates():
    service = EngineService.for_test()
    body = json.dumps(
        {
            "raw": "wozaixie",
            "options": {"max_candidates": 0},
        }
    ).encode()

    status, payload = service.handle("POST", "/decode", body)

    assert status == 400
    assert payload["status"] == "bad_request"


@pytest.mark.parametrize(
    "body",
    [
        b"",
        b"{",
        b"[]",
        json.dumps({"raw": "ni", "extra": 1}).encode(),
        json.dumps({"raw": "ni", "options": {"maxCandidates": 1}}).encode(),
    ],
)
def test_decode_rejects_bad_request_bodies(body: bytes):
    service = EngineService.for_test()

    status, payload = service.handle("POST", "/decode", body)

    assert status == 400
    assert payload["status"] == "bad_request"


def test_decode_returns_error_response_when_engine_raises():
    service = EngineService.for_test(baseline=RaisingBaselineAdapter())
    body = json.dumps({"raw": "ni"}).encode()

    status, payload = service.handle("POST", "/decode", body)

    assert status == 500
    assert payload["status"] == "error"
    assert payload["candidates"] == []
    assert "latency_ms" in payload


def test_decode_keeps_space_delimited_sentence_online_when_one_segment_fails():
    service = EngineService.for_test(
        baseline=PartiallyFailingBaselineAdapter(),
        lexicon=EnglishLexicon.default(),
    )
    body = json.dumps({"raw": "wozaixie huichao code review"}).encode()

    status, payload = service.handle("POST", "/decode", body)

    assert status == 200
    assert payload["status"] == "ok"
    assert payload["candidates"][0]["text"] == "我在写 huichao code review"


def test_decode_limits_candidates_from_options():
    service = EngineService.for_test(baseline=MultiCandidateBaselineAdapter())
    body = json.dumps(
        {
            "raw": "ni",
            "options": {"max_candidates": 1},
        }
    ).encode()

    status, payload = service.handle("POST", "/decode", body)

    assert status == 200
    assert [candidate["text"] for candidate in payload["candidates"]] == ["你"]


def test_rewrite_uses_rewrite_engine():
    service = EngineService.for_test(
        rewrite_provider=lambda text: [text.replace("weird", "奇怪")]
    )
    body = json.dumps(
        {"text": "我在写 code review，感觉这个实现有点 weird"}
    ).encode()

    status, payload = service.handle("POST", "/rewrite", body)

    assert status == 200
    assert set(payload) == {"candidates", "latency_ms", "status"}
    assert payload["status"] == "ok"
    candidate = payload["candidates"][0]
    assert candidate["text"] == "我在写 code review，感觉这个实现有点 奇怪"
    assert candidate["source"] == "rewrite"


@pytest.mark.parametrize(
    "body",
    [
        b"",
        b"{",
        b"[]",
        json.dumps({"text": "ni", "extra": 1}).encode(),
        json.dumps({"raw": "ni"}).encode(),
    ],
)
def test_rewrite_rejects_bad_request_bodies(body: bytes):
    service = EngineService.for_test()

    status, payload = service.handle("POST", "/rewrite", body)

    assert status == 400
    assert payload["status"] == "bad_request"


def test_rewrite_returns_error_response_when_provider_raises():
    service = EngineService.for_test(rewrite_provider=RaisingRewriteProvider())
    body = json.dumps({"text": "ni"}).encode()

    status, payload = service.handle("POST", "/rewrite", body)

    assert status == 500
    assert payload["status"] == "error"
    assert payload["candidates"] == []
    assert "latency_ms" in payload


def test_unknown_route_returns_not_found():
    service = EngineService.for_test()

    status, payload = service.handle("GET", "/missing", b"")

    assert status == 404
    assert payload["status"] == "not_found"


def test_encode_json_returns_utf8_without_ascii_escaping():
    payload = {"text": "我在写"}

    encoded = encode_json(payload)

    assert encoded == json.dumps(payload, ensure_ascii=False).encode("utf-8")


@pytest.mark.parametrize(
    ("header_value", "expected"),
    [
        (None, 0),
        ("0", 0),
        ("12", 12),
    ],
)
def test_parse_content_length_accepts_non_negative_values(
    header_value: str | None,
    expected: int,
):
    assert service_server._parse_content_length(header_value) == expected


@pytest.mark.parametrize("header_value", ["abc", "-1"])
def test_parse_content_length_rejects_malformed_or_negative_values(
    header_value: str,
):
    assert service_server._parse_content_length(header_value) is None
