import json

import httpx
import pytest
from pydantic import ValidationError

from best_input_method.core.models import Candidate
from best_input_method.llm import DeepSeekClient, DeepSeekSettings, apply_llm_rerank_payload
from best_input_method.rewrite import DeepSeekRewriteProvider


@pytest.mark.parametrize("response", [{}, [], {"choices": []}, {"choices": [{"message": {"content": "[]"}}]}])
def test_bad_model_response_is_redacted(response):
    settings = DeepSeekSettings(api_key="test-only-canary")
    with httpx.Client(transport=httpx.MockTransport(lambda req: httpx.Response(200, json=response))) as http:
        with pytest.raises(ValueError, match="Invalid DeepSeek JSON response"):
            DeepSeekClient(settings, http).chat_json("instructions", "text")
    assert "test-only-canary" not in repr(settings) + settings.model_dump_json()


@pytest.mark.parametrize("url", ["http://external.invalid", "https://a:b@example.com", "https://example.com/?auth=true"])
def test_refuses_cleartext_or_credential_bearing_model_urls(url):
    with pytest.raises(ValidationError):
        DeepSeekSettings(base_url=url)


def test_rerank_handles_invalid_types_and_duplicates_and_keeps_local_candidates():
    local = [Candidate(text="我在写 API")]
    data = {"ranked": [None, {}, 1, " ", "not a local candidate"], "generated": ["ok", "ok", "\n", False]}
    result = apply_llm_rerank_payload(local, [], data)
    assert [entry.text for entry in result] == ["ok", "我在写 API"]


def test_rewrite_filters_unusable_responses_and_preserves_technical_names():
    class Client:
        is_configured = True

        def chat_json(self, system_prompt, user_prompt):
            assert json.loads(user_prompt)["text"] == "我在写 API"
            return {"rewrites": [None, {}, 3, "我在写接口", "我在写 api", "正在写 API", "正在写 API"]}

    assert DeepSeekRewriteProvider(Client())("我在写 API") == ["正在写 API"]
