import pytest
from pydantic import ValidationError

from best_input_method.service.models import (
    DecodeOptions,
    DecodeRequest,
    DecodeResponse,
    RewriteRequest,
    RewriteResponse,
)


def test_decode_request_defaults():
    request = DecodeRequest(raw="wozaixie code review")

    assert request.raw == "wozaixie code review"
    assert request.context.before == ""
    assert request.options.max_candidates == 9
    assert request.options.mode == "composition"


def test_decode_response_round_trips_candidate_payload():
    response = DecodeResponse(
        candidates=[
            {
                "text": "我在写 code review",
                "source": "local",
                "score": 23.0,
                "spans": [
                    {"raw": "wozaixie", "kind": "pinyin", "protected": False},
                    {"raw": "code review", "kind": "english", "protected": True},
                ],
            }
        ],
        latency_ms=12.0,
        status="ok",
    )

    payload = response.model_dump(mode="json")

    assert payload["status"] == "ok"
    assert payload["candidates"][0]["text"] == "我在写 code review"


def test_rewrite_request_accepts_text():
    request = RewriteRequest(text="我在写 code review")

    assert request.text == "我在写 code review"


def test_rewrite_response_round_trips_candidate_payload():
    response = RewriteResponse(
        candidates=[
            {
                "text": "我在写 code review。",
                "source": "rewrite",
                "score": 0.0,
            }
        ],
        latency_ms=15.0,
        status="ok",
    )

    payload = response.model_dump(mode="json")

    assert payload["status"] == "ok"
    assert payload["candidates"][0]["source"] == "rewrite"


@pytest.mark.parametrize("max_candidates", [0, 10])
def test_decode_options_rejects_out_of_bounds_max_candidates(max_candidates):
    with pytest.raises(ValidationError):
        DecodeOptions(max_candidates=max_candidates)


def test_decode_options_rejects_camel_case_max_candidates():
    with pytest.raises(ValidationError):
        DecodeOptions(maxCandidates=5)
