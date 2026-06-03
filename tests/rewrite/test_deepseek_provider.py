from best_input_method.rewrite.deepseek import DeepSeekRewriteProvider


def test_deepseek_rewrite_provider_returns_rewrites():
    class FakeClient:
        is_configured = True

        def chat_json(self, system_prompt: str, user_prompt: str) -> dict:
            assert "json" in system_prompt.lower()
            assert "code review" in user_prompt
            return {
                "rewrites": [
                    "我在写 code review，感觉这个实现有点奇怪。",
                    "我在做 code review，感觉这个实现不太合理。",
                ]
            }

    provider = DeepSeekRewriteProvider(FakeClient())

    rewrites = provider("我在写 code review，感觉这个实现有点 weird")

    assert rewrites[0] == "我在写 code review，感觉这个实现有点奇怪。"


def test_deepseek_rewrite_provider_disabled_without_key():
    class FakeClient:
        is_configured = False

    provider = DeepSeekRewriteProvider(FakeClient())

    assert provider("hello") == []
