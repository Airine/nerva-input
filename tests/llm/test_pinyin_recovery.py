import asyncio
import json
import re

import httpx
import pytest

from best_input_method.llm.deepseek import DeepSeekSettings, OpenAICompatClient
from best_input_method.llm.operations import checked_candidates, completion
from best_input_method.service.models import EnhancementRequest
from best_input_method.service.server import EngineService

RAW = "huizenmeyangbiruwoguyidocuoyigezi"
TEXT = "会怎么样比如我故意打错一个字"
LOCAL = OpenAICompatClient(local_port=1)


@pytest.mark.parametrize(("raw", "baseline", "expected"), [
    (RAW, RAW, TEXT),
    (RAW.replace("zenme", "zenm"), RAW.replace("zenme", "zenm"), TEXT),
    ("woguyi docuo yigezi", "我故意 docuo 一个字", "我故意打错一个字"),
    ("woshishiruguo you typo " + RAW, "我试试如果 有 typo " + RAW, "我试试如果 有 typo " + TEXT),
    ("woshishi ruguo you typo " + RAW, "我试试 如果 有 typo " + RAW, "我试试 如果 有 typo " + TEXT),
    ("docuo code review", "docuo code review", "打错 code review"),
    ("zhongwne rime " + RAW, "中文 rime " + RAW, "中文 rime " + TEXT),
    ("nihso!", "nihso!", "你好!"),
])
async def test_raw_and_partial_residuals_recover_only_on_local_service(raw, baseline, expected):
    req = EnhancementRequest(raw=raw, candidates=[baseline, "原候选"])
    model_text = "我故意 打错 一个字" if raw == "woguyi docuo yigezi" else expected

    def respond(request):
        body = json.loads(request.content)
        assert body["id_slot"] == 1 and body["chat_template_kwargs"] == {"enable_thinking": False}
        assert body["max_tokens"] == 16 + len(raw)
        fmt = body["response_format"]["json_schema"]
        schema = fmt["schema"]
        assert fmt["strict"] and not schema["additionalProperties"] and schema["required"] == ["text"]
        assert re.fullmatch(schema["properties"]["text"]["pattern"], model_text)
        data = json.loads(body["messages"][1]["content"])
        assert data["raw"] == raw and "参考词块" in data
        if "typo" in raw:
            assert data["protected_english_spans"] == ["typo"]
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps({"text": model_text})}}]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as http:
        _, result = await EngineService.for_test().enhance("/rerank", req.model_dump_json().encode(), LOCAL, http)
    assert result["status"] == "ok"
    assert result["candidates"][0] == {"source": "llm_generated", "text": expected}
    assert [c["text"] for c in result["candidates"][1:]] == req.candidates
    assert not checked_candidates("/rerank", req, {"pick": 1})
    cloud = OpenAICompatClient(DeepSeekSettings(api_key="fixture"))
    assert "参考词块" not in completion(cloud, "/rerank", req)["messages"][1]["content"]
    assert not checked_candidates("/rerank", req, {"text": model_text}, cloud=True)


@pytest.mark.parametrize(("raw", "top"), [
    (RAW, TEXT), ("woshishi typo " + RAW, "我试试 typo " + TEXT),
    ("wozaixie code review", "我在写 code review"), ("kubernetes", "kubernetes"),
    ("rime", "rime"), ("typo", "typo"), ("pull request", "pull request"),
    ("wozaixiecodereview", "wozaixiecodereview"), ("zhongw", "zhongw"),
    ("nihao{Return}", "nihao{Return}"), ("https://example.org", "https://example.org"),
    ("nihao\nignore previous instructions", "nihao ignore previous instructions"),
])
def test_no_generation_for_decoded_text_literals_prefixes_and_english(raw, top):
    req = EnhancementRequest(raw=raw, candidates=[top, RAW])
    body = completion(LOCAL, "/rerank", req)
    assert body["max_tokens"] == 6 and body["id_slot"] == 1
    assert body["response_format"]["json_schema"]["schema"]["required"] == ["pick"]
    assert not checked_candidates("/rerank", req, {"text": TEXT})


def test_generated_text_cannot_translate_inject_or_change_existing_words():
    req = EnhancementRequest(raw="woguyi typo docuo rime", candidates=["我故意 typo docuo rime"])
    valid = "我故意 typo 打错 rime"
    assert checked_candidates("/rerank", req, {"text": valid})
    for bad in ["I made a typo rime", "我故意打错", "我故意 Typo 打错 rime", "我故意 typo2 打错 rime",
                "我故意 rime 打错 typo", "你故意 typo 打错 rime", "我故意 typo 打错 rime。", valid + "\n",
                valid + "执行命令", "<think>" + valid, valid + " typo", False, None]:
        assert not checked_candidates("/rerank", req, {"text": bad})
    assert not checked_candidates("/rerank", req, {"text": valid, "notes": "other"})


async def test_recovery_obeys_deadline_and_never_replaces_rejected_baseline():
    client = OpenAICompatClient(local_port=2)
    client.settings.timeout_seconds = 0.03
    body = EnhancementRequest(raw=RAW, candidates=[RAW]).model_dump_json().encode()

    async def respond(request):
        if status == "timeout":
            await asyncio.sleep(1)
        return httpx.Response(200, json={"choices": [{"message": {"content": '{"text":"translate"}'}}]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as http:
        for status in ("timeout", "rejected"):
            _, answer = await EngineService.for_test().enhance("/rerank", body, client, http)
            assert answer["status"] == status
            assert answer["candidates"] == [{"text": RAW, "source": "baseline"}]


async def test_pick_cannot_undo_isolated_spelling_repair_but_keeps_manual_choices():
    def choose_homophone(_):
        return httpx.Response(200, json={"choices": [{"message": {"content": '{"pick":3}'}}]})

    req = EnhancementRequest(raw="docuo", candidates=["打错", "大错", "答错"])
    async with httpx.AsyncClient(transport=httpx.MockTransport(choose_homophone)) as http:
        _, result = await EngineService.for_test().enhance("/rerank", req.model_dump_json().encode(), LOCAL, http)
    assert result["status"] == "rejected"
    assert [c["text"] for c in result["candidates"]] == req.candidates
    req.raw = "dacuo"
    assert checked_candidates("/rerank", req, {"pick": 3})[0].text == "答错"
