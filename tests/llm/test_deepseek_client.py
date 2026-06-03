import json

import httpx

from best_input_method.llm.deepseek import DeepSeekClient, DeepSeekSettings


def test_deepseek_client_posts_openai_compatible_json_request():
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["headers"] = request.headers
        captured["body"] = json.loads(request.content.decode("utf-8"))
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": '{"ranked":["我在写 code review"],"generated":[]}'
                        }
                    }
                ]
            },
        )

    http_client = httpx.Client(transport=httpx.MockTransport(handler))
    client = DeepSeekClient(
        DeepSeekSettings(api_key="test-key"),
        http_client=http_client,
    )

    payload = client.chat_json(
        system_prompt="Return json.",
        user_prompt='{"hello":"world"}',
    )

    assert payload["ranked"] == ["我在写 code review"]
    assert captured["url"] == "https://api.deepseek.com/chat/completions"
    assert captured["headers"]["authorization"] == "Bearer test-key"
    assert captured["body"]["model"] == "deepseek-v4-flash"
    assert captured["body"]["thinking"] == {"type": "disabled"}
    assert captured["body"]["response_format"] == {"type": "json_object"}
