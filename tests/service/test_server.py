import json

from best_input_method.baseline import (
    BaselineAdapter,
    BaselineResult,
    MockBaselineAdapter,
)
from best_input_method.core.models import Candidate
from best_input_method.lexicon import EnglishLexicon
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


def test_health_returns_ok():
    service = EngineService.for_test()

    status, payload = service.handle("GET", "/health", b"")

    assert status == 200
    assert payload["status"] == "ok"
    assert payload["baseline"] == "mock"


def test_decode_uses_composition_engine():
    service = EngineService.for_test(
        baseline=MockBaselineAdapter(),
        lexicon=EnglishLexicon.default(),
    )
    body = json.dumps({"raw": "wozaixie code review"}).encode()

    status, payload = service.handle("POST", "/decode", body)

    assert status == 200
    assert payload["status"] == "ok"
    assert payload["candidates"][0]["text"] == "我在写 code review"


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


def test_unknown_route_returns_not_found():
    service = EngineService.for_test()

    status, payload = service.handle("GET", "/missing", b"")

    assert status == 404
    assert payload["status"] == "not_found"


def test_encode_json_returns_utf8_without_ascii_escaping():
    payload = {"text": "我在写"}

    encoded = encode_json(payload)

    assert encoded == json.dumps(payload, ensure_ascii=False).encode("utf-8")
