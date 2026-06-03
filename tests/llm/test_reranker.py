from best_input_method.core.models import Candidate, Span, SpanKind
from best_input_method.llm.reranker import DeepSeekReranker, apply_llm_rerank_payload


def test_llm_rerank_rejects_protected_span_violation():
    local = [Candidate(text="我在写 code review", source="local")]
    protected = [
        Span(raw="code review", start=8, end=18, kind=SpanKind.ENGLISH, protected=True)
    ]
    payload = {
        "ranked": ["我在写 代码 review", "我在写 code review"],
        "generated": [],
        "notes": "bad first suggestion",
    }

    reranked = apply_llm_rerank_payload(local, protected, payload)

    assert reranked[0].text == "我在写 code review"


def test_deepseek_reranker_uses_client_payload():
    class FakeClient:
        is_configured = True

        def chat_json(self, system_prompt: str, user_prompt: str) -> dict:
            assert "json" in system_prompt.lower()
            assert "code review" in user_prompt
            return {
                "ranked": ["我在写 code review"],
                "generated": [],
                "notes": "kept protected span",
            }

    reranker = DeepSeekReranker(FakeClient())
    local = [Candidate(text="我在写 code review", source="local")]
    protected = [
        Span(raw="code review", start=8, end=18, kind=SpanKind.ENGLISH, protected=True)
    ]

    result = reranker.rerank("wozaixie code review", local, protected)

    assert result.candidates[0].text == "我在写 code review"
    assert result.status == "DeepSeek rerank applied."
