from best_input_method.service.models import DecodeRequest, DecodeResponse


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
